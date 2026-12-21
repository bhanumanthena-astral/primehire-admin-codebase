"""Changing one custom candidate's dates, against a mocked PrimeHire; no live call or email."""
import json
from datetime import datetime, timedelta, timezone

import httpx
import pytest

from app.models.recruitment import now
from app.services import primehire_api
from app.services.outbox_crypto import decrypt_body
from tests.test_custom_assessment_reports import PrimeHire
from tests.test_custom_assessments import BASE, add, client, headers, linked, provider, rows  # noqa: F401 - fixtures


@pytest.fixture
def primehire(monkeypatch, provider):
    fake = PrimeHire(monkeypatch)
    fake.puts, fake.reply = [], 206

    async def put(url, headers=None, json=None):
        fake.puts.append((url, json))
        if isinstance(fake.reply, Exception):
            raise fake.reply
        return httpx.Response(fake.reply, json={'message': 'Interview has been rescheduled'})
    provider.put = put
    return fake


async def one(client, db):
    await linked(client, db)
    end = now() + timedelta(days=30)
    await db.assessments.update_one({'jobId': 'JOB-1'}, {'$set': {'windowStart': now() - timedelta(days=2), 'windowEnd': end}})
    key = add(client, 'asha@example.test', 'Asha').json()['candidateKey']
    return key, await db.custom_assessment_candidates.find_one({'candidateKey': key})


def body(revision=0, start=None, end=None, **extra):
    start, end = start or now() - timedelta(hours=1), end or now() + timedelta(days=3)
    return {'expectedRevision': revision, 'startDate': start.isoformat(), 'endDate': end.isoformat(), 'reason': 'Asked for more time', **extra}


def change(client, key, payload, **who):
    return client.put(f'{BASE}/candidates/{key}/dates', headers=headers(**who), json=payload)


@pytest.mark.asyncio
async def test_change_sends_ist_digits_once_and_keeps_access(client, db, primehire):
    key, stored = await one(client, db)
    end = (now() + timedelta(days=3)).replace(hour=18, minute=29, second=0, microsecond=0)
    result = change(client, key, body(end=end))
    assert result.status_code == 200 and result.json()['result'] == 'changed'
    [(url, sent)] = primehire.puts
    assert url.endswith(f"/interview/{stored['interviewId']}/reschedule")
    assert sent['end_time'] == end.strftime('%Y-%m-%d') + 'T23:59:00.000+00:00'  # 18:29 UTC is 23:59 IST.
    saved = await db.custom_assessment_candidates.find_one({'candidateKey': key})
    assert saved['windowEnd'].replace(tzinfo=timezone.utc) == end and saved['datesRevision'] == 1
    assert saved['credentialsEncrypted'] == stored['credentialsEncrypted']
    assert result.json()['candidate']['datesRevision'] == 1 and result.json()['candidate']['canChangeDates']

    assert change(client, key, body()).status_code == 409  # Stale revision: PrimeHire is not called.
    assert len(primehire.puts) == 1
    assert change(client, key, body(1)).status_code == 200
    entry = await db.audit_log.find_one({'action': 'custom_assessment.dates_changed'})
    assert entry['details']['reason'] == 'Asked for more time' and 'before' in entry['details'] and 'after' in entry['details']
    assert 'asha@example.test' not in json.dumps([r async for r in db.audit_log.find({})], default=str)


@pytest.mark.asyncio
async def test_submitted_is_refused_and_started_needs_confirmation(client, db, primehire):
    key, stored = await one(client, db)
    primehire.status[stored['interviewId']] = {'started': True, 'submitted': True}
    assert change(client, key, body(confirmRestart=True)).status_code == 409
    primehire.status[stored['interviewId']] = {'started': True, 'submitted': False}
    asked = change(client, key, body())
    assert asked.status_code == 200 and asked.json()['result'] == 'confirm_restart'
    assert primehire.puts == [] and not (await db.custom_assessment_candidates.find_one({'candidateKey': key})).get('datesRevision')
    done = change(client, key, body(confirmRestart=True)).json()
    assert done['result'] == 'changed' and done['candidate']['attemptState'] == 'not_started'


@pytest.mark.asyncio
async def test_dates_stay_inside_an_open_assessment(client, db, primehire):
    key, _ = await one(client, db)
    assert 'itself ends' in change(client, key, body(end=now() + timedelta(days=31))).json()['detail']
    assert 'itself opens' in change(client, key, body(start=now() - timedelta(days=5))).json()['detail']
    past = body(start=now() - timedelta(days=1), end=now() - timedelta(minutes=1))
    assert change(client, key, past).status_code == 422
    assert change(client, key, {**body(), 'endDate': '2027-01-01T10:00:00'}).status_code == 422  # No timezone.
    assert change(client, key, {**body(), 'reason': '  '}).status_code == 422
    assert change(client, key, {**body(), 'orgId': 'other'}).status_code == 422
    await db.assessments.update_one({'jobId': 'JOB-1'}, {'$set': {'windowEnd': now() - timedelta(minutes=1)}})
    ended = change(client, key, body())
    assert ended.status_code == 409 and 'Extend it first' in ended.json()['detail']
    assert primehire.puts == [] and primehire.status_calls == 0


@pytest.mark.asyncio
@pytest.mark.parametrize('reply,code,text', [(httpx.ReadTimeout('slow'), 504, 'did not confirm'), (500, 504, 'did not confirm'), (422, 502, 'refused')])
async def test_failures_keep_old_dates_are_shown_and_never_retried(client, db, primehire, reply, code, text):
    key, stored = await one(client, db)
    primehire.reply = reply
    failed = change(client, key, body())
    assert failed.status_code == code and text in failed.json()['detail'] and len(primehire.puts) == 1
    row = rows(client)['items'][0]
    assert text in row['datesError'] and row['datesRevision'] == 1
    saved = await db.custom_assessment_candidates.find_one({'candidateKey': key})
    assert saved['windowEnd'] == stored['windowEnd'] and saved['datesPendingAt'] is None
    primehire.reply = 206
    again = change(client, key, body(1)).json()  # Saving again is safe and clears the message.
    assert again['result'] == 'changed' and again['candidate']['datesError'] is None


@pytest.mark.asyncio
async def test_unreachable_status_or_a_change_in_flight_changes_nothing(client, db, primehire):
    key, _ = await one(client, db)
    primehire.fail = True
    assert change(client, key, body()).status_code == 503
    primehire.fail = False
    await db.custom_assessment_candidates.update_one({'candidateKey': key}, {'$set': {'datesPendingAt': now()}})
    assert change(client, key, body()).status_code == 409
    assert primehire.puts == []
    assert change(client, key, body(), org='other').status_code == 404
    assert client.post(f'{BASE}/candidates/{key}/dates/email', headers=headers(org='other')).status_code == 404


@pytest.mark.asyncio
async def test_new_deadline_email_is_optional_once_per_change_and_has_no_password(client, db, primehire):
    key, _ = await one(client, db)
    email = lambda: client.post(f'{BASE}/candidates/{key}/dates/email', headers=headers())
    assert email().status_code == 409  # Nothing changed yet.
    client.post(f'{BASE}/JOB-1/send-emails', headers=headers(), json={'candidateKeys': [key]})
    end = datetime(now().year, now().month, now().day, 18, 29, tzinfo=timezone.utc) + timedelta(days=2)
    assert change(client, key, body(end=end)).json()['candidate']['canEmailDates']
    kind = {'kind': 'custom_assessment_dates'}
    assert await db.email_outbox.count_documents(kind) == 0  # Never automatic.
    sent = email()
    assert sent.status_code == 200 and sent.json()['datesEmailed'] and not sent.json()['canEmailDates']
    assert email().status_code == 409 and await db.email_outbox.count_documents(kind) == 1
    message = json.loads(decrypt_body((await db.email_outbox.find_one(kind))['payloadEncrypted']))
    assert '11:59 PM IST' in message['html'] and 'synthetic-pass' not in message['html'] and 'https://' not in message['html']
    assert change(client, key, body(1)).json()['candidate']['canEmailDates']  # A later change can be emailed again.


@pytest.mark.asyncio
async def test_resending_a_failed_invitation_uses_the_new_deadline(client, db, primehire):
    key, _ = await one(client, db)
    send = lambda: client.post(f'{BASE}/JOB-1/send-emails', headers=headers(), json={'candidateKeys': [key]})
    send()
    await db.email_outbox.update_one({'entityKey': key}, {'$set': {'status': 'failed'}})
    end = datetime(now().year, now().month, now().day, 7, 45, tzinfo=timezone.utc) + timedelta(days=4)
    change(client, key, body(end=end))
    assert send().json()['queued'] == 1
    message = await db.email_outbox.find_one({'entityKey': key})
    assert '01:15 PM IST' in json.loads(decrypt_body(message['payloadEncrypted']))['html'] and message['status'] == 'pending'
