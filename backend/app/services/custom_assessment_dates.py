"""Change one custom candidate's assessment window at PrimeHire, keeping the same link and password.

PrimeHire resets a started attempt when it is rescheduled and never reports the stored deadline
back, so a started attempt needs confirmation and an unclear reply is shown, never retried here.
"""
import asyncio
import json
import logging
from datetime import timedelta
from html import escape

from fastapi import HTTPException
from pymongo import ReturnDocument

from ..models.jobs import BackgroundJobRepository
from ..models.outbox import EmailOutboxRepository
from ..models.recruitment import now
from .candidate_management import utc
from .company_settings import company_sender_name
from .custom_assessments import audit, candidates, find, messages, public, unprotect
from .job_timezone import interview_zone
from .outbox_crypto import encrypt_body

logger = logging.getLogger(__name__)

NOTICE_KIND = 'custom_assessment_dates'
IN_PROGRESS = timedelta(minutes=5)
UNCERTAIN = 'PrimeHire did not confirm the new dates. They may or may not be active. Save the dates again to be sure.'
REFUSED = 'PrimeHire refused the new dates. The previous dates still apply.'


def ist(value):
    return utc(value).astimezone(interview_zone(None)).strftime('%d %b %Y, %I:%M %p IST')


def notice_key(row):
    return f"{NOTICE_KIND}:{row['candidateKey']}:{row.get('interviewId')}:{row.get('datesRevision') or 0}"


async def with_notice(db, org_id, row):
    """The list row, including its invitation email state."""
    sent = await messages(db, org_id, [row['candidateKey']])
    return public(row, sent.get(row['candidateKey']))


async def check_window(db, user, row, start, end):
    assessment = await db['assessments'].find_one({'orgId': user.org_id, 'jobId': row['assessmentId']})
    if not assessment or assessment.get('isActive') is False:
        raise HTTPException(409, 'This assessment is no longer active, so its dates cannot be changed.')
    opens = utc(assessment.get('windowStart') or assessment.get('startDate'))
    closes = utc(assessment.get('windowEnd') or assessment.get('endDate'))
    if closes and closes <= now():
        raise HTTPException(409, f'The assessment itself ended on {ist(closes)}. Extend it first with Edit dates on the Assessments page.')
    if end <= now():
        raise HTTPException(422, 'Choose an end date in the future.')
    if closes and end > closes:
        raise HTTPException(422, f'The assessment itself ends on {ist(closes)}. Choose an earlier end, or extend the assessment first.')
    if opens and start < opens.replace(second=0, microsecond=0):
        raise HTTPException(422, f'The assessment itself opens on {ist(opens)}. Choose a later start.')


async def change_dates(db, user, key, payload):
    from .primehire_api import RescheduleRefused, get_interview_status, reschedule_interview
    row = await find(db, user, key)
    interview = row.get('interviewId')
    if row['state'] != 'generated' or not interview:
        raise HTTPException(409, 'This candidate has no assessment link yet.')
    pending = row.get('datesPendingAt')
    if (row.get('datesRevision') or 0) != payload.expectedRevision or (pending and utc(pending) > now() - IN_PROGRESS):
        raise HTTPException(409, 'These dates were just changed or are being changed. Refresh the list and try again.')
    start, end = utc(payload.startDate), utc(payload.endDate)
    await check_window(db, user, row, start, end)
    try:
        status = await asyncio.wait_for(get_interview_status(interview_id=interview, timeout_s=8), timeout=20)
    except Exception:  # noqa: BLE001 - nothing was changed; never expose provider details
        raise HTTPException(503, 'PrimeHire could not be reached, so nothing was changed. Try again shortly.') from None
    if status.get('submitted'):
        raise HTTPException(409, 'This candidate has already submitted the assessment, so the dates cannot be changed.')
    started = bool(status.get('started'))
    if started and not payload.confirmRestart:
        return {'result': 'confirm_restart', 'candidate': await with_notice(db, user.org_id, row)}

    # One caller wins: the revision moves before PrimeHire is contacted.
    claimed = await candidates(db).find_one_and_update(
        {'orgId': user.org_id, 'candidateKey': key, 'state': 'generated', 'interviewId': interview,
         'datesRevision': payload.expectedRevision or None},
        {'$set': {'datesRevision': payload.expectedRevision + 1, 'datesPendingAt': now(), 'updatedAt': now()}},
        return_document=ReturnDocument.AFTER)
    if not claimed:
        raise HTTPException(409, 'These dates were just changed or are being changed. Refresh the list and try again.')
    mine = {'orgId': user.org_id, 'candidateKey': key, 'datesRevision': claimed['datesRevision']}
    details = {'assessmentId': row['assessmentId'], 'reason': payload.reason, 'restarted': started,
        'before': {'start': ist(row['windowStart']), 'end': ist(row['windowEnd'])}, 'after': {'start': ist(start), 'end': ist(end)}}
    try:
        await reschedule_interview(interview_id=interview, start_time=start, end_time=end)
    except Exception as exc:  # noqa: BLE001 - every failure must release the row and be shown
        refused = isinstance(exc, RescheduleRefused)
        message = REFUSED if refused else UNCERTAIN
        await candidates(db).update_one(mine, {'$set': {'datesPendingAt': None, 'datesError': message, 'updatedAt': now()}})
        await audit(db, user, 'dates_change_failed', key, {**details, 'uncertain': not refused})
        logger.warning('Custom assessment reschedule failed: %s', type(exc).__name__)
        raise HTTPException(502 if refused else 504, message) from None
    changes = {'windowStart': start, 'windowEnd': end, 'datesPendingAt': None, 'datesError': None,
               'datesChangedAt': now(), 'updatedAt': now()}
    if started:
        changes.update(attemptState='not_started', attemptStartedAt=None)
    saved = await candidates(db).find_one_and_update(mine, {'$set': changes}, return_document=ReturnDocument.AFTER)
    await audit(db, user, 'dates_changed', key, details)
    return {'result': 'changed', 'candidate': await with_notice(db, user.org_id, saved or claimed)}


def render_notice(*, name, title, start, end, company):
    return {'subject': ' '.join(f'New deadline for your assessment — {title}'.split())[:300], 'html':
        '<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;padding:28px">'
        f'<p>Dear {escape(name)},</p><p>The dates for your online assessment <strong>{escape(title)}</strong> have changed.</p>'
        f'<p>It is now available from {ist(start)} until <strong>{ist(end)}</strong>.</p>'
        '<p>Use the same link and password from your invitation email.</p>'
        f'<p>Good luck,<br>{escape(company)}</p></div>'}


async def email_dates(db, user, key):
    """One notice per date change; pressing twice never sends twice."""
    row = await find(db, user, key)
    current = await with_notice(db, user.org_id, row)
    if not current['canEmailDates']:
        raise HTTPException(409, 'There is no new deadline to email for this candidate.')
    assessment = await db['assessments'].find_one({'orgId': user.org_id, 'jobId': row['assessmentId']}) or {}
    email = unprotect(row['emailEncrypted'])
    rendered = render_notice(name=row['name'], title=assessment.get('jobTitle') or 'Online assessment',
        start=row['windowStart'], end=row['windowEnd'], company=await company_sender_name(db, user.org_id))
    message = await EmailOutboxRepository(db).enqueue(org_id=user.org_id, kind=NOTICE_KIND,
        entity_type='custom_assessment_candidate', entity_key=key, to_email=email, to_name=row['name'],
        subject=rendered['subject'], dedupe_key=notice_key(row),
        payload_encrypted=encrypt_body(json.dumps({'to': email, **rendered})))
    await BackgroundJobRepository(db).enqueue(org_id=user.org_id, kind='email_send', entity_type='outbox_message',
        entity_key=message['messageId'], payload={'messageId': message['messageId']})
    saved = await candidates(db).find_one_and_update({'orgId': user.org_id, 'candidateKey': key,
        'datesRevision': row['datesRevision']}, {'$set': {'datesEmailedRevision': row['datesRevision'], 'updatedAt': now()}},
        return_document=ReturnDocument.AFTER)
    await audit(db, user, 'dates_emailed', key, {'assessmentId': row['assessmentId'], 'datesRevision': row['datesRevision']})
    return await with_notice(db, user.org_id, saved or row)
