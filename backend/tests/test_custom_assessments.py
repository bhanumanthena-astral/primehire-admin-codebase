"""Custom Assessment Creator against a mocked PrimeHire API; no live call or email."""
import asyncio
import json
import logging
from datetime import timedelta

import httpx
import pytest
from cryptography.fernet import Fernet
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.models.recruitment import now
from app.security.deps import get_db
from app.security.rate_limit import limiter
from app.security.tokens import create_access_token
from app.services import candidate_management, custom_assessments as service, email_send
from app.services.company_settings import company_sender_name
from app.services.worker import run_once
from migrations.custom_assessments_v2 import upgrade

BASE = '/api/custom-assessments'
PASSWORD = 'synthetic-pass-9'


class Provider:
    """Stands in for httpx.AsyncClient; records requests and replays planned replies."""
    def __init__(self):
        self.calls, self.plan = [], []

    def client(self, **_):
        return self

    async def __aenter__(self):
        return self

    async def __aexit__(self, *_):
        return False

    async def post(self, url, headers=None, json=None):
        self.calls.append((url, json))
        step = self.plan.pop(0) if self.plan else 200
        if isinstance(step, Exception):
            raise step
        status, body = step if isinstance(step, tuple) else (step, None)
        person = json['candidates'][0]['candidate_id']
        if body is None:
            body = {'data': [{'candidate_id': person, 'interview_id': 'int-' + person[:8],
                'url': 'https://assess.example.test/' + person, 'password': PASSWORD}]} if status == 200 else {'detail': 'refused'}
        return httpx.Response(status, json=body)


@pytest.fixture
def provider(monkeypatch):
    fake = Provider()
    monkeypatch.setattr(candidate_management.httpx, 'AsyncClient', fake.client)
    monkeypatch.setattr('app.services.assessment_management.provider_connection', lambda: ('https://provider.test', {}))
    return fake


@pytest.fixture
def client(db, monkeypatch):
    monkeypatch.setattr(settings, 'jwt_secret', 'custom-assessment-test-secret-at-least-32-chars')
    monkeypatch.setattr(settings, 'outbox_encryption_key', Fernet.generate_key().decode())
    monkeypatch.setattr(settings, 'mongodb_database', 'primehire_admin_v2')
    limiter._history.clear()
    app.dependency_overrides[get_db] = lambda: db
    with TestClient(app) as value:
        yield value
    app.dependency_overrides.pop(get_db, None)


def headers(org='default', role='super_admin', **extra):
    return {'Authorization': 'Bearer ' + create_access_token(user_id='root', org_id=org, role=role, session_id='s', **extra)}


async def assessment(db, key='JOB-1', org='default', **changes):
    await db.assessments.insert_one({'orgId': org, 'jobId': key, 'jobTitle': 'Backend <Engineer>', 'roundType': 'TECHNICAL',
        'publicationState': 'published', 'isActive': True, 'windowStart': now() - timedelta(days=1),
        'windowEnd': now() + timedelta(days=3), 'createdAt': now(), **changes})


async def linked(client, db, **changes):
    await assessment(db, **changes)
    assert client.post(BASE, headers=headers(), json={'assessmentId': 'JOB-1'}).status_code == 200


def add(client, email='asha@example.test', name='Asha Rao'):
    return client.post(f'{BASE}/JOB-1/candidates', headers=headers(), json={'name': name, 'email': email})


def rows(client, query=''):
    return client.get(f'{BASE}/JOB-1/candidates{query}', headers=headers()).json()


def send(client, *keys):
    return client.post(f'{BASE}/JOB-1/send-emails', headers=headers(), json={'candidateKeys': list(keys)})


@pytest.mark.asyncio
async def test_generate_reveal_and_encrypted_storage(client, db, provider, caplog):
    caplog.set_level(logging.DEBUG)
    await linked(client, db)
    result = add(client, ' Asha@Example.test ')
    assert result.status_code == 200, result.text
    assert result.headers['cache-control'] == 'no-store'
    body = result.json()
    assert body['credentials'] == {'email': 'asha@example.test', 'password': PASSWORD,
        'link': 'https://assess.example.test/' + body['candidateKey']}
    url, sent = provider.calls[0]
    assert url.endswith('/interview') and sent['job_id'] == 'JOB-1' and sent['round_type'] == 'TECHNICAL'
    assert 'asha' not in json.dumps(sent).lower()  # PrimeHire receives neither name nor email.
    listed = rows(client)
    assert listed['total'] == 1 and listed['items'][0]['emailMasked'] == 'a***@example.test' and listed['items'][0]['canSend']
    secrets = [PASSWORD, 'asha@example.test', 'assess.example.test']
    stored = json.dumps([r async for r in db.custom_assessment_candidates.find({})], default=str)
    reveal = client.post(f"{BASE}/candidates/{body['candidateKey']}/reveal", headers=headers())
    assert reveal.json() == body['credentials']
    audits = [r async for r in db.audit_log.find({})]
    assert {'custom_assessment.linked', 'custom_assessment.generated', 'custom_assessment.credentials_revealed'} <= {r['action'] for r in audits}
    for text in [json.dumps(listed), stored, json.dumps(audits, default=str), caplog.text]:
        assert not any(secret in text for secret in secrets)


@pytest.mark.asyncio
async def test_repeat_and_failed_attempts_never_duplicate(client, db, provider):
    await linked(client, db)
    provider.plan = [(400, None), httpx.ReadTimeout('slow')]
    assert add(client).status_code == 502
    assert rows(client)['items'][0]['state'] == 'failed'
    timeout = add(client)  # The form retries a failed candidate.
    assert timeout.status_code == 504 and 'safely try again' in timeout.json()['detail']
    row = rows(client)['items'][0]
    assert row['state'] == 'unconfirmed' and row['canRetry'] and not row['canSend']
    assert len(provider.calls) == 2  # A timeout is not retried on its own.
    path = f"{BASE}/candidates/{row['candidateKey']}/retry"
    # PrimeHire created it the first time: adopt this candidate's existing link.
    provider.plan = [(409, {'message': 'Interview already exists', 'data': {'candidate_id': row['candidateKey'],
        'interview_id': 'old', 'url': 'https://assess.example.test/old', 'password': PASSWORD}})]
    assert client.post(path, headers=headers()).json()['credentials']['link'].endswith('/old')
    assert client.post(path, headers=headers()).status_code == 409
    again = add(client, 'ASHA@example.test').json()
    assert again['alreadyExists'] and 'credentials' not in again
    assert len(provider.calls) == 3 and len({c[1]['candidates'][0]['candidate_id'] for c in provider.calls}) == 1
    assert rows(client)['total'] == 1


@pytest.mark.asyncio
async def test_in_progress_lock_and_stale_recovery(client, db, provider):
    await linked(client, db)
    key = add(client).json()['candidateKey']
    where = {'candidateKey': key}
    await db.custom_assessment_candidates.update_one(where, {'$set': {'state': 'generating', 'updatedAt': now()}})
    assert add(client).status_code == 409
    assert client.post(f'{BASE}/candidates/{key}/retry', headers=headers()).status_code == 409
    await db.custom_assessment_candidates.update_one(where, {'$set': {'updatedAt': now() - timedelta(minutes=6)}})
    assert rows(client)['items'][0]['state'] == 'unconfirmed'
    assert client.post(f'{BASE}/candidates/{key}/retry', headers=headers()).json()['state'] == 'generated'


@pytest.mark.asyncio
async def test_duplicate_without_link_and_missing_password(client, db, provider):
    await linked(client, db)
    provider.plan = [(409, {'message': 'Interview already exists'}),
        (200, {'data': {'interview_id': 'i', 'url': 'https://assess.example.test/x'}})]
    assert add(client).status_code == 504
    row = add(client, 'b@example.test').json()
    assert row['credentials']['password'] is None and not row['canSend'] and 'password' in row['error']
    assert send(client, row['candidateKey']).json()['items'][0]['result'] == 'skipped'
    assert client.get(f'{BASE}/JOB-1/sendable', headers=headers()).json() == {'candidateKeys': []}


@pytest.mark.asyncio
async def test_bulk_send_is_isolated_and_never_repeats(client, db, provider, monkeypatch):
    await linked(client, db)
    keys = [add(client, f'p{n}@example.test', f'P{n}').json()['candidateKey'] for n in range(3)]
    assert set(client.get(f'{BASE}/JOB-1/sendable', headers=headers()).json()['candidateKeys']) == set(keys)
    await db.custom_assessment_candidates.update_one({'candidateKey': keys[1]}, {'$set': {'credentialsEncrypted': 'broken'}})
    result = send(client, *keys, keys[0], 'missing').json()
    assert [row['result'] for row in result['items']] == ['queued', 'failed', 'queued', 'failed']
    assert result['queued'] == 2
    assert {row['result'] for row in send(client, keys[0], keys[2]).json()['items']} == {'skipped'}
    assert await db.email_outbox.count_documents({}) == 2
    assert PASSWORD not in json.dumps([r async for r in db.email_outbox.find({})], default=str)

    delivered, refuse = [], {'p0@example.test'}
    async def deliver(to, name, subject, html, **_):
        delivered.append((to, subject, html))
        if to in refuse:
            error = email_send.EmailSendError('Email provider refused the message (400).')
            error.status_code = 400
            raise error
        return 'ok'
    monkeypatch.setattr(email_send, 'send_via_zepto', deliver)
    monkeypatch.setattr(settings, 'email_dry_run', False)
    monkeypatch.setattr(email_send, 'recipient_allowed', lambda _: True)
    async def drain():
        while await run_once(db, ['email_send']):
            pass
    await drain()
    states = {row['candidateKey']: row for row in rows(client)['items']}
    assert states[keys[0]]['emailState'] == 'failed' and states[keys[2]]['emailState'] == 'sent'
    assert len(delivered) == 2
    html = next(body for to, _, body in delivered if to == 'p2@example.test')
    assert PASSWORD in html and 'IST' in html and 'Elite HR' in html and 'Backend &lt;Engineer&gt;' in html
    assert all(PASSWORD not in subject for _, subject, _ in delivered)

    refuse.clear()
    remaining = client.get(f'{BASE}/JOB-1/sendable', headers=headers()).json()['candidateKeys']
    assert keys[0] in remaining and keys[2] not in remaining  # Only the refused email may be sent again.
    assert send(client, *keys[::2]).json()['queued'] == 1
    await email_send.recover_email_jobs(db)
    await drain()
    assert [to for to, _, _ in delivered].count('p2@example.test') == 1
    assert {r['emailState'] for r in rows(client)['items'] if r['candidateKey'] != keys[1]} == {'sent'}


@pytest.mark.asyncio
async def test_dry_run_and_expired_rows(client, db, provider, monkeypatch):
    await linked(client, db)
    monkeypatch.setattr(settings, 'email_dry_run', True)
    first, second = (add(client, f'{n}@example.test').json()['candidateKey'] for n in 'ab')
    await db.custom_assessment_candidates.update_one({'candidateKey': second}, {'$set': {'windowEnd': now() - timedelta(minutes=1)}})
    result = send(client, first, second).json()['items']
    assert result[0]['result'] == 'queued' and 'ended' in result[1]['reason']
    while await run_once(db, ['email_send']):
        pass
    assert {r['emailState'] for r in rows(client)['items']} == {'test_mode', 'not_sent'}


@pytest.mark.asyncio
async def test_org_isolation_pagination_and_validation(client, db, provider):
    await linked(client, db)
    key = add(client).json()['candidateKey']
    add(client, 'two@example.test')
    page = rows(client, '?limit=1&skip=1')
    assert page['total'] == 2 and len(page['items']) == 1
    other = headers('beta')
    assert client.get(BASE, headers=other).json() == {'items': [], 'total': 0}
    assert client.get(f'{BASE}/JOB-1/candidates', headers=other).status_code == 404
    assert client.post(f'{BASE}/candidates/{key}/reveal', headers=other).status_code == 404
    assert client.post(f'{BASE}/JOB-1/send-emails', headers=other, json={'candidateKeys': [key]}).status_code == 404
    assert client.post(BASE, headers=other, json={'assessmentId': 'JOB-1'}).status_code == 404
    for bad in [{'name': '', 'email': 'a@b.co'}, {'name': 'A', 'email': 'nope'}, {'name': 'A\nB', 'email': 'a@b.co'},
                {'name': 'A', 'email': 'a@b.co', 'orgId': 'x'}]:
        assert client.post(f'{BASE}/JOB-1/candidates', headers=headers(), json=bad).status_code == 422
    assert client.get(f'{BASE}?limit=101', headers=headers()).status_code == 422
    assert send(client).status_code == 422 and send(client, *map(str, range(101))).status_code == 422
    linked_rows = client.get(BASE, headers=headers()).json()
    assert linked_rows['items'][0]['candidateCount'] == 2 and linked_rows['total'] == 1


@pytest.mark.asyncio
async def test_only_open_published_assessments_can_be_linked(client, db):
    await assessment(db, 'OPEN')
    await assessment(db, 'NOEND', windowEnd=None)
    await assessment(db, 'DRAFT', publicationState='draft')
    await assessment(db, 'OFF', isActive=False)
    await assessment(db, 'ENDED', windowEnd=now() - timedelta(days=1))
    found = client.get(f'{BASE}/available?search=backend', headers=headers()).json()
    assert {row['assessmentId'] for row in found['items']} == {'OPEN', 'NOEND'}
    for key in ['DRAFT', 'OFF', 'ENDED']:
        assert client.post(BASE, headers=headers(), json={'assessmentId': key}).status_code == 409
    for _ in range(2):
        assert client.post(BASE, headers=headers(), json={'assessmentId': 'NOEND'}).status_code == 200
    assert await db.custom_assessment_links.count_documents({}) == 1
    start, end = service.window({})
    assert end - start == timedelta(days=7)
    later = now() + timedelta(days=1)
    assert service.window({'windowStart': later})[0] == later


@pytest.mark.asyncio
async def test_missing_encryption_key_and_write_limit(client, db, provider, monkeypatch):
    await linked(client, db)
    monkeypatch.setattr(settings, 'outbox_encryption_key', '')
    monkeypatch.setattr(settings, 'recruitment_outbox_encryption_key', '')
    assert add(client).status_code == 503 and not provider.calls
    limiter._history.clear()
    codes = [client.post(f'{BASE}/candidates/x/reveal', headers=headers()).status_code for _ in range(61)]
    assert codes[0] == 404 and codes[-1] == 429


@pytest.mark.asyncio
async def test_view_as_session_is_refused(client, db):
    await db.users.insert_one({'userId': 'root', 'orgId': 'default', 'role': 'super_admin', 'isActive': True})
    await db.users.insert_one({'userId': 'boss', 'orgId': 'default', 'role': 'super_admin', 'isActive': True})
    assert client.get(BASE, headers=headers(impersonating='boss')).status_code == 403


@pytest.mark.asyncio
async def test_sender_name_and_migration(db, monkeypatch):
    monkeypatch.setattr(settings, 'email_from_name', 'Elite HR')
    await db.organizations.insert_one({'orgId': 'default', 'name': 'PrimeHire'})
    await db.organizations.insert_one({'orgId': 'ccc', 'name': 'CCC'})
    assert await company_sender_name(db, 'default') == 'Elite HR'
    assert await company_sender_name(db, 'ccc') == 'CCC'
    await db.company_settings.insert_one({'_id': 'default', 'email': {'mode': 'custom', 'fromName': 'Own Brand'}})
    assert await company_sender_name(db, 'default') == 'Own Brand'
    assert (await upgrade(db, dry_run=True))['backfill'] is False

    class Other:
        name = 'legacy'
    with pytest.raises(RuntimeError):
        await upgrade(Other())


def test_migration_creates_unique_indexes():
    import mongomock_motor
    async def check():
        database = mongomock_motor.AsyncMongoMockClient()['primehire_admin_v2']
        for _ in range(2):
            assert (await upgrade(database))['status'] == 'applied'
        assert (await database.custom_assessment_candidates.index_information())['custom_asm_candidate']['unique']
    asyncio.run(check())
