"""Custom Assessment Creator: each candidate's attempt status and PrimeHire report.

Status and reports come from PrimeHire through background jobs, never a request
fan-out. Reports are display only: nothing here changes a stage or sends email.
Raw provider envelopes stay on the server; the browser gets the rendered content.
"""
import asyncio
import hashlib
import json
import re
from datetime import datetime, timedelta, timezone

from fastapi import HTTPException

from ..models.jobs import BackgroundJobRepository
from ..models.recruitment import now
from .candidate_management import utc
from .custom_assessments import audit, candidates, find, require_link
from .interview_window import PROVIDER_ZONE
from .report_content import generation_status, presentation
from .resume_intake_projection import project_management_profile

SYNC_KIND = 'custom_report_sync'
SYNC_BATCH = 50
STALE_AFTER = timedelta(minutes=10)
READY = {'Completed', 'Partial'}
STATUS_FILTERS = {
    'not_started': {'attemptState': {'$nin': ['in_progress', 'submitted']}},
    'in_progress': {'attemptState': 'in_progress'},
    'submitted': {'attemptState': 'submitted'},
    'report_ready': {'reportReady': True},
}
REFERENCE = re.compile(r'[\w.:-]{1,200}', re.ASCII)


def reports(db):
    return db['custom_assessment_reports']


def report_id(row):
    return f"custom_report:{row['candidateKey']}:{row['interviewId']}"


def provider_clock(value):
    """PrimeHire reports times without a zone, on its IST clock (see INTERVIEW_WINDOW_INVESTIGATION.md)."""
    if not value:
        return None
    if isinstance(value, str):
        try:
            value = datetime.fromisoformat(value.strip().replace('Z', '+00:00').replace(' ', 'T', 1))
        except ValueError:
            return None
    if not isinstance(value, datetime):
        return None
    if value.tzinfo is None:
        value = value.replace(tzinfo=PROVIDER_ZONE)
    return value.astimezone(timezone.utc)


def attempt_public(row):
    """Fields the candidate list shows about the attempt and its report."""
    state = row.get('attemptState') or 'not_started'
    return {'attemptState': state, 'attemptStartedAt': utc(row.get('attemptStartedAt')),
        'attemptSubmittedAt': utc(row.get('attemptSubmittedAt')), 'reportStatus': row.get('reportStatus'),
        'reportReady': bool(row.get('reportReady')), 'syncedAt': utc(row.get('syncedAt')),
        'syncError': row.get('syncError')}


async def queue_sync(db, user, assessment_id, *, only_stale=False):
    """Queue one bounded batch of status/report jobs; the least recently synced go first."""
    await require_link(db, user, assessment_id)
    query = {'orgId': user.org_id, 'assessmentId': assessment_id, 'state': 'generated',
             'interviewId': {'$type': 'string', '$ne': ''}}
    if only_stale:
        query['reportStatus'] = {'$ne': 'Completed'}
        query['$or'] = [{'syncedAt': None}, {'syncedAt': {'$lte': now() - STALE_AFTER}}]
    rows = await candidates(db).find(query).sort([('syncedAt', 1), ('createdAt', 1)]).limit(SYNC_BATCH + 1).to_list(SYNC_BATCH + 1)
    jobs = BackgroundJobRepository(db)
    queued = 0
    for row in rows[:SYNC_BATCH]:
        dedupe = f"custom-report-sync:{user.org_id}:{row['candidateKey']}:{row['interviewId']}"
        existing = await db['background_jobs'].find_one({'orgId': user.org_id, 'dedupeKey': dedupe})
        if existing and existing.get('status') in {'done', 'dead'}:
            await db['background_jobs'].update_one({'_id': existing['_id'], 'status': existing['status']}, {'$set': {
                'status': 'pending', 'attempts': 0, 'runAfter': now(), 'leaseUntil': None, 'lastError': None}})
        elif not existing:
            await jobs.enqueue(org_id=user.org_id, kind=SYNC_KIND, entity_type='custom_assessment_candidate',
                entity_key=row['candidateKey'], payload={'candidateKey': row['candidateKey'], 'interviewId': row['interviewId']},
                dedupe_key=dedupe)
        queued += 1
    if queued and not only_stale:
        await audit(db, user, 'sync_requested', assessment_id, {'queued': queued})
    return {'queued': queued, 'hasMore': len(rows) > SYNC_BATCH}


def fingerprint(raw):
    return hashlib.sha256(json.dumps(raw, sort_keys=True, default=str).encode()).hexdigest()


async def sync_candidate(db, task):
    """Background job: read PrimeHire status, then its report once submitted."""
    from .primehire_api import get_interview_status, get_report_envelope
    org, payload = task['orgId'], task['payload']
    row = await candidates(db).find_one({'orgId': org, 'candidateKey': payload['candidateKey']})
    if not row or row.get('interviewId') != payload['interviewId'] or row.get('state') != 'generated':
        return {'skipped': 'candidate changed'}
    where = {'orgId': org, 'candidateKey': row['candidateKey'], 'interviewId': row['interviewId']}
    try:
        status = await asyncio.wait_for(get_interview_status(interview_id=row['interviewId'], timeout_s=8), timeout=30)
        submitted, available = bool(status.get('submitted')), bool(status.get('reportAvailable'))
        raw = None
        if submitted or available:
            raw = await asyncio.wait_for(get_report_envelope(interview_id=row['interviewId'], timeout_s=8), timeout=30)
    except Exception:
        await candidates(db).update_one(where, {'$set': {
            'syncError': 'PrimeHire could not be reached. The status will be checked again.', 'updatedAt': now()}})
        raise RuntimeError('Custom assessment report sync unavailable') from None
    assessment = await db['assessments'].find_one({'orgId': org, 'jobId': row['assessmentId']}) or {}
    round_type = str(assessment.get('roundType') or 'TECHNICAL').upper()
    content = presentation(raw, round_type)
    report_status = generation_status(raw, content, report_available=available, submitted=submitted)
    state = 'submitted' if submitted else 'in_progress' if status.get('started') else 'not_started'
    changes = {'attemptState': state, 'attemptStartedAt': provider_clock(status.get('startedAt')),
        'attemptSubmittedAt': provider_clock(status.get('submittedAt')), 'reportStatus': report_status,
        'syncedAt': now(), 'syncError': None, 'updatedAt': now()}
    version = row.get('reportVersion') or 0
    if raw:
        key, mark = report_id(row), fingerprint(raw)
        previous = await reports(db).find_one({'_id': key, 'orgId': org})
        if not previous or previous.get('fingerprint') != mark:
            version += 1
            await reports(db).update_one({'_id': key, 'orgId': org}, {'$set': {
                'orgId': org, 'candidateKey': row['candidateKey'], 'assessmentId': row['assessmentId'],
                'interviewId': row['interviewId'], 'roundType': round_type, 'status': report_status,
                'fingerprint': mark, 'source': raw, 'version': version, 'capturedAt': now(), 'updatedAt': now()},
                '$setOnInsert': {'createdAt': now()}}, upsert=True)
            from ..models.hiring import AuditLogRepository
            await AuditLogRepository(db).log(org_id=org, actor_user_id='system', action='custom_assessment.report_captured',
                resource_type='custom_assessment', resource_id=row['candidateKey'],
                details={'assessmentId': row['assessmentId'], 'version': version, 'status': report_status})
        changes['reportVersion'] = version
    changes['reportReady'] = bool(version) and report_status in READY
    await candidates(db).update_one(where, {'$set': changes})
    return {'candidateKey': row['candidateKey'], 'attemptState': state, 'reportStatus': report_status}


async def stored_report(db, user, key):
    row = await find(db, user, key)
    stored = await reports(db).find_one({'orgId': user.org_id, 'candidateKey': key, 'interviewId': row.get('interviewId')}) \
        if row.get('interviewId') else None
    if not stored or not row.get('reportReady'):
        raise HTTPException(409, 'This report is not ready yet. Sync status and reports, then try again.')
    return row, stored


async def read_report(db, user, key):
    """Rendered report for the existing viewer; media URLs are fetched separately and audited."""
    from .reporting import report_view_source
    row, stored = await stored_report(db, user, key)
    assessment = await db['assessments'].find_one({'orgId': user.org_id, 'jobId': row['assessmentId']}) or {}
    content = presentation(stored['source'], stored['roundType'])
    content.pop('media', None)
    content['assessmentQuestions'] = [{field: q.get(field) for field in
        ['id', 'questionId', 'question_id', 'text', 'question', 'options', 'correctOption', 'correct_option']}
        for q in assessment.get('questions', []) if isinstance(q, dict)]
    content = project_management_profile(content)
    if content.get('schemaSupported'):
        content['viewReport'] = report_view_source(stored['source'])
    metadata = {'reportId': key, 'candidateId': key, 'candidateName': row['name'], 'applicationId': '',
        'jobId': row['assessmentId'], 'jobTitle': assessment.get('jobTitle') or row['assessmentId'],
        'roundId': row['assessmentId'], 'roundType': stored['roundType'], 'attemptId': row['interviewId'],
        'version': stored['version'], 'status': stored['status'], 'generationStatus': stored['status'],
        'capturedAt': utc(stored.get('capturedAt')), 'updatedAt': utc(stored.get('updatedAt')),
        'roundCompletedAt': utc(row.get('attemptSubmittedAt')), 'isCurrent': True, 'isOfficialAttempt': True, 'canView': True}
    await audit(db, user, 'report_viewed', key, {'assessmentId': row['assessmentId'], 'version': stored['version']})
    return {'metadata': metadata, 'content': content}


async def media_url(db, user, key, reference):
    """One question's video URL, checked against the allowed media hosts and audited."""
    from ..api.reporting import validate_media_url
    if not REFERENCE.fullmatch(reference):
        raise HTTPException(404, 'Question video is unavailable')
    row, stored = await stored_report(db, user, key)
    url = presentation(stored['source'], stored['roundType']).get('media', {}).get(reference)
    if not isinstance(url, str):
        raise HTTPException(404, 'Question video is unavailable')
    await validate_media_url(url)
    await audit(db, user, 'video_viewed', key, {'assessmentId': row['assessmentId'], 'questionReference': reference})
    return {'url': url}
