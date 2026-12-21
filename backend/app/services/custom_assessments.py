"""Custom Assessment Creator: PrimeHire credentials and invitations without a job application.

Links, passwords and email addresses are encrypted at rest, leave the server only
on generation or an audited reveal, and never reach logs, audit details or URLs.
"""
import json
import logging
import re
from datetime import timedelta
from html import escape
from uuid import uuid4

from fastapi import HTTPException
from pymongo import ReturnDocument
from pymongo.errors import DuplicateKeyError

from ..models.custom_assessments import link_identity, provider_candidate_id
from ..models.hiring import AuditLogRepository
from ..models.jobs import BackgroundJobRepository
from ..models.outbox import EmailOutboxRepository, mask_recipient, recipient_hash
from ..models.recruitment import now
from .candidate_link_crypto import decrypt_link, encrypt_link
from .candidate_management import assessment_for, create_provider_link, utc
from .company_settings import company_sender_name
from .job_timezone import interview_zone
from .outbox_crypto import OutboxCryptoError, encrypt_body

logger = logging.getLogger(__name__)

EMAIL_KIND = 'custom_assessment_invite'
STALE = timedelta(minutes=5)
DEFAULT_WINDOW = timedelta(days=7)
MAX_SELECT_ALL = 1000
UNCONFIRMED = 'PrimeHire did not confirm this link. You can safely try again.'
EMAIL_STATES = {'pending': 'sending', 'sending': 'sending', 'failed': 'failed', 'cancelled': 'failed'}


async def audit(db, user, action, key, details=None):
    await AuditLogRepository(db).log(org_id=user.org_id, actor_user_id=user.user_id,
        action='custom_assessment.' + action, resource_type='custom_assessment', resource_id=key, details=details or {})


def candidates(db):
    return db['custom_assessment_candidates']


async def available(db, user, search, skip, limit):
    """Published, active assessments that have not ended."""
    filters = [{'orgId': user.org_id}, {'publicationState': {'$nin': ['draft', 'publishing', 'uncertain']}},
               {'isActive': {'$ne': False}}, {'$or': [{'windowEnd': None}, {'windowEnd': {'$gt': now()}}]}]
    if search:
        pattern = {'$regex': re.escape(search), '$options': 'i'}
        filters.append({'$or': [{'jobTitle': pattern}, {'jobId': pattern}]})
    query = {'$and': filters}
    rows = await db['assessments'].find(query).sort([('createdAt', -1), ('jobId', 1)]).skip(skip).limit(limit).to_list(limit)
    return {'items': [assessment_public(row) for row in rows], 'total': await db['assessments'].count_documents(query)}


def assessment_public(row):
    return {'assessmentId': row['jobId'], 'title': row.get('jobTitle') or row['jobId'], 'roundType': row.get('roundType'),
            'endsAt': utc(row.get('windowEnd') or row.get('endDate'))}


async def link(db, user, assessment_id):
    assessment = await assessment_for(db, user, assessment_id)
    try:
        await db['custom_assessment_links'].insert_one({'_id': link_identity(user.org_id, assessment_id), 'orgId': user.org_id,
            'assessmentId': assessment_id, 'createdBy': user.user_id, 'createdAt': now()})
    except DuplicateKeyError:
        pass  # Already linked: open it.
    else:
        await audit(db, user, 'linked', assessment_id)
    return assessment_public(assessment)


async def links(db, user, skip, limit):
    query = {'orgId': user.org_id}
    rows = await db['custom_assessment_links'].find(query).sort('createdAt', -1).skip(skip).limit(limit).to_list(limit)
    found = {row['jobId']: row for row in await db['assessments'].find(
        {'orgId': user.org_id, 'jobId': {'$in': [row['assessmentId'] for row in rows]}}).to_list(limit)}
    items = []
    for row in rows:
        key = row['assessmentId']
        items.append({**assessment_public(found.get(key) or {'jobId': key}),
                      'candidateCount': await candidates(db).count_documents({**query, 'assessmentId': key})})
    return {'items': items, 'total': await db['custom_assessment_links'].count_documents(query)}


async def require_link(db, user, assessment_id):
    if not await db['custom_assessment_links'].find_one({'orgId': user.org_id, 'assessmentId': assessment_id}):
        raise HTTPException(404, 'Link this assessment first')


async def messages(db, org_id, keys):
    rows = await db['email_outbox'].find({'orgId': org_id, 'kind': EMAIL_KIND, 'entityKey': {'$in': keys}},
        {'payloadEncrypted': 0}).to_list(len(keys)) if keys else []
    return {row['entityKey']: row for row in rows}


def is_stale(row):
    return row['state'] == 'generating' and utc(row['updatedAt']) <= now() - STALE


def attempt_public(row):
    from .custom_assessment_reports import attempt_public as fields
    return fields(row)


def public(row, message=None):
    state = 'unconfirmed' if is_stale(row) else row['state']
    if message is None:
        email_state = 'not_sent'
    elif message['status'] == 'sent':
        email_state = 'test_mode' if message.get('sentVia') == 'dry_run' else 'sent'
    else:
        email_state = EMAIL_STATES.get(message['status'], 'failed')
    expired = bool(row.get('windowEnd') and utc(row['windowEnd']) <= now())
    return {'candidateKey': row['candidateKey'], 'name': row['name'], 'emailMasked': row['emailMasked'],
        'state': state, 'error': UNCONFIRMED if state == 'unconfirmed' else row.get('error'),
        'hasPassword': bool(row.get('hasPassword')), 'startsAt': utc(row.get('windowStart')), 'endsAt': utc(row.get('windowEnd')),
        'expired': expired, 'createdAt': utc(row['createdAt']), 'emailState': email_state,
        'emailError': (message or {}).get('lastError') if email_state == 'failed' else None,
        'emailedAt': utc((message or {}).get('sentAt')) if email_state == 'sent' else None,
        'canSend': state == 'generated' and bool(row.get('hasPassword')) and not expired and email_state in {'not_sent', 'failed'},
        'canRetry': state in {'failed', 'unconfirmed'}, **dates_public(row, state, email_state), **attempt_public(row)}


def dates_public(row, state, email_state):
    """Date-change fields; an invitation sent before the change still shows the old deadline."""
    revision = row.get('datesRevision') or 0
    outdated = bool(row.get('datesChangedAt')) and email_state in {'sent', 'sending', 'test_mode'}
    emailed = bool(revision) and row.get('datesEmailedRevision') == revision
    return {'datesRevision': revision, 'datesChangedAt': utc(row.get('datesChangedAt')), 'datesError': row.get('datesError'),
        'canChangeDates': state == 'generated' and bool(row.get('interviewId')) and row.get('attemptState') != 'submitted',
        'datesEmailed': outdated and emailed,
        'canEmailDates': outdated and not emailed and not row.get('datesError') and utc(row['windowEnd']) > now()}


async def listing(db, user, assessment_id, skip, limit, status=None):
    from .custom_assessment_reports import STATUS_FILTERS
    await require_link(db, user, assessment_id)
    query = {'orgId': user.org_id, 'assessmentId': assessment_id, **(STATUS_FILTERS[status] if status else {})}
    rows = await candidates(db).find(query).sort([('createdAt', -1), ('candidateKey', 1)]).skip(skip).limit(limit).to_list(limit)
    sent = await messages(db, user.org_id, [row['candidateKey'] for row in rows])
    return {'items': [public(row, sent.get(row['candidateKey'])) for row in rows],
            'total': await candidates(db).count_documents(query)}


async def sendable(db, user, assessment_id):
    """Every candidate 'Select all' may email, across all pages."""
    await require_link(db, user, assessment_id)
    rows = await candidates(db).find({'orgId': user.org_id, 'assessmentId': assessment_id, 'state': 'generated',
        'hasPassword': True, 'windowEnd': {'$gt': now()}}).sort('createdAt', -1).limit(MAX_SELECT_ALL).to_list(MAX_SELECT_ALL)
    sent = await messages(db, user.org_id, [row['candidateKey'] for row in rows])
    return {'candidateKeys': [row['candidateKey'] for row in rows if public(row, sent.get(row['candidateKey']))['canSend']]}


def window(assessment):
    start = max(now(), utc(assessment.get('windowStart') or assessment.get('startDate')) or now())
    return start, utc(assessment.get('windowEnd') or assessment.get('endDate')) or start + DEFAULT_WINDOW


async def generate(db, user, assessment_id, payload):
    await require_link(db, user, assessment_id)
    assessment = await assessment_for(db, user, assessment_id)
    email = payload.email.lower()
    key = provider_candidate_id(user.org_id, assessment_id, email)
    start, end = window(assessment)
    attempt = uuid4().hex
    row = {'_id': 'custom_candidate:' + key, 'candidateKey': key, 'orgId': user.org_id, 'assessmentId': assessment_id,
        'name': payload.name, 'emailMasked': mask_recipient(email), 'emailHash': recipient_hash(email),
        'emailEncrypted': protect(email), 'state': 'generating', 'attemptId': attempt, 'hasPassword': False,
        'windowStart': start, 'windowEnd': end, 'createdBy': user.user_id, 'createdAt': now(), 'updatedAt': now()}
    try:
        await candidates(db).insert_one(row)
    except DuplicateKeyError:
        existing = await find(db, user, key)
        if existing['state'] == 'generated':
            sent = await messages(db, user.org_id, [key])
            return {**public(existing, sent.get(key)), 'alreadyExists': True}
        if public(existing)['state'] == 'generating':
            raise HTTPException(409, 'This assessment is already being generated. Please wait a moment.') from None
        row = await claim(db, existing, start, end)
    return await provision(db, user, row, assessment)


async def retry(db, user, key):
    row = await find(db, user, key)
    if not public(row)['canRetry']:
        raise HTTPException(409, 'This candidate does not need another attempt. Refresh the list.')
    assessment = await assessment_for(db, user, row['assessmentId'])
    return await provision(db, user, await claim(db, row, *window(assessment)), assessment)


async def find(db, user, key):
    row = await candidates(db).find_one({'orgId': user.org_id, 'candidateKey': key})
    if not row:
        raise HTTPException(404, 'Candidate not found')
    return row


async def claim(db, row, start, end):
    """One caller wins; the provider candidate ID never changes between attempts."""
    claimed = await candidates(db).find_one_and_update(
        {'orgId': row['orgId'], 'candidateKey': row['candidateKey'], 'state': row['state'], 'attemptId': row['attemptId']},
        {'$set': {'state': 'generating', 'attemptId': uuid4().hex, 'error': None, 'windowStart': start, 'windowEnd': end,
                  'updatedAt': now()}}, return_document=ReturnDocument.AFTER)
    if not claimed:
        raise HTTPException(409, 'This assessment is already being generated. Please wait a moment.')
    return claimed


def protect(value):
    try:
        return encrypt_link(value)
    except OutboxCryptoError:
        raise HTTPException(503, 'Secure storage for assessment passwords is not configured') from None


def unprotect(value):
    try:
        return decrypt_link(value)
    except OutboxCryptoError:
        raise HTTPException(503, 'The saved assessment details cannot be opened') from None


async def provision(db, user, row, assessment):
    mine = {'orgId': user.org_id, 'candidateKey': row['candidateKey'], 'attemptId': row['attemptId'], 'state': 'generating'}
    try:
        record = await create_provider_link({'assessmentId': row['assessmentId'], 'candidateId': row['candidateKey'],
            'startDate': utc(row['windowStart']), 'endDate': utc(row['windowEnd'])}, assessment, adopt_existing=True)
        password = str(record.get('password') or '')
        changes = {'state': 'generated', 'interviewId': record.get('interviewId') or None, 'hasPassword': bool(password),
            'credentialsEncrypted': protect(json.dumps({'link': record['link'], 'password': password})),
            'error': None if password else 'PrimeHire did not return a password, so this link cannot be emailed.'}
    except HTTPException as exc:
        uncertain = exc.status_code == 504
        message = UNCONFIRMED if uncertain else (
            'PrimeHire is not connected. Ask your administrator to check its access keys.' if exc.status_code == 503
            else 'PrimeHire refused this request. Check that the assessment is still open, then try again.')
        await candidates(db).update_one(mine, {'$set': {'state': 'unconfirmed' if uncertain else 'failed', 'error': message, 'updatedAt': now()}})
        await audit(db, user, 'generate_failed', row['candidateKey'], {'assessmentId': row['assessmentId'], 'uncertain': uncertain})
        logger.warning('Custom assessment generation failed: status=%s', exc.status_code)
        raise HTTPException(exc.status_code, message) from None
    saved = await candidates(db).find_one_and_update(mine, {'$set': {**changes, 'updatedAt': now()}}, return_document=ReturnDocument.AFTER)
    if not saved:
        raise HTTPException(409, 'This candidate changed while the link was being created. Refresh the list.')
    await audit(db, user, 'generated', row['candidateKey'], {'assessmentId': row['assessmentId']})
    return {**public(saved), 'alreadyExists': False, 'credentials': credentials(saved)}


def credentials(row):
    saved = json.loads(unprotect(row['credentialsEncrypted'])) if row.get('credentialsEncrypted') else {}
    return {'email': unprotect(row['emailEncrypted']), 'link': saved.get('link') or None, 'password': saved.get('password') or None}


async def reveal(db, user, key):
    row = await find(db, user, key)
    result = credentials(row)
    await audit(db, user, 'credentials_revealed', key, {'assessmentId': row['assessmentId']})
    return result


def render(*, name, title, link, password, start, end, company):
    zone = interview_zone(None)
    opens, closes = (value.astimezone(zone).strftime('%d %b %Y, %I:%M %p IST') for value in (start, end))
    href = escape(link, quote=True)
    return {'subject': ' '.join(f'Your assessment invitation — {title}'.split())[:300], 'html':
        '<div style="font-family:Arial,sans-serif;max-width:640px;margin:auto;padding:28px">'
        f'<p>Dear {escape(name)},</p><p>You are invited to complete the online assessment for <strong>{escape(title)}</strong>.</p>'
        f'<p>Start here: <a href="{href}">{href}</a></p><p>Password: <strong>{escape(password)}</strong></p>'
        f'<p>Available from {opens} until {closes}.</p><p>Good luck,<br>{escape(company)}</p></div>'}


async def send(db, user, assessment_id, keys):
    """Queue one encrypted message per candidate; a bad row never blocks the others."""
    await require_link(db, user, assessment_id)
    assessment = await db['assessments'].find_one({'orgId': user.org_id, 'jobId': assessment_id}) or {}
    title, company = assessment.get('jobTitle') or 'Online assessment', await company_sender_name(db, user.org_id)
    rows = {row['candidateKey']: row for row in await candidates(db).find(
        {'orgId': user.org_id, 'assessmentId': assessment_id, 'candidateKey': {'$in': keys}}).to_list(len(keys))}
    sent = await messages(db, user.org_id, keys)
    items = []
    for key in keys:
        try:
            result = await send_one(db, user, rows.get(key), sent.get(key), title, company)
        except Exception as exc:  # noqa: BLE001 - isolate each candidate; log the type only
            logger.warning('Custom assessment email could not be queued: %s', type(exc).__name__)
            result = {'result': 'failed', 'reason': 'This email could not be queued. Try again.'}
        items.append({'candidateKey': key, **result})
    queued = sum(item['result'] == 'queued' for item in items)
    await audit(db, user, 'emails_queued', assessment_id, {'requested': len(keys), 'queued': queued})
    return {'items': items, 'queued': queued}


async def send_one(db, user, row, message, title, company):
    if not row:
        return {'result': 'failed', 'reason': 'Candidate not found.'}
    status = public(row, message)
    if status['emailState'] in {'sent', 'sending', 'test_mode'}:
        return {'result': 'skipped', 'reason': 'This email was already sent.'}
    if not status['canSend']:
        return {'result': 'skipped', 'reason': 'The assessment time has ended.' if status['expired'] else 'There is no link and password to send yet.'}
    outbox = EmailOutboxRepository(db)
    access = credentials(row)
    rendered = render(name=row['name'], title=title, link=access['link'], password=access['password'],
        start=utc(row['windowStart']), end=utc(row['windowEnd']), company=company)
    body = encrypt_body(json.dumps({'to': access['email'], 'subject': rendered['subject'], 'html': rendered['html']}))
    if message:
        # The dates may have changed since the failed attempt: send the current ones.
        await db['email_outbox'].update_one({'orgId': user.org_id, 'messageId': message['messageId'], 'status': 'failed', 'wiped': False},
            {'$set': {'payloadEncrypted': body, 'subject': rendered['subject']}})
        if not await outbox.requeue(message['messageId'], user.org_id):
            return {'result': 'failed', 'reason': 'This email cannot be sent again.'}
    else:
        message = await outbox.enqueue(org_id=user.org_id, kind=EMAIL_KIND, entity_type='custom_assessment_candidate',
            entity_key=row['candidateKey'], to_email=access['email'], to_name=row['name'], subject=rendered['subject'],
            payload_encrypted=body)
    # A finished job for a requeued message is revived by recover_email_jobs.
    await BackgroundJobRepository(db).enqueue(org_id=user.org_id, kind='email_send', entity_type='outbox_message',
        entity_key=message['messageId'], payload={'messageId': message['messageId']})
    return {'result': 'queued'}
