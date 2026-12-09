from datetime import timedelta

from app.config import settings
from app.models.recruitment import now
from app.services import recruitment
from tests.test_recruitment import client, create, headers


async def test_report_capabilities_and_application_history_contract(client):
    response = await client.get('/api/reporting/capabilities', headers=headers())
    assert response.status_code == 200, response.text
    assert response.json()['enabled'] is True
    response = await client.get('/api/reporting/applications/app0', headers=headers())
    assert response.status_code == 200, response.text
    assert response.json()['application']['applicationId'] == 'app0'
    denied = await client.get('/api/reporting/applications/app0', headers=headers('hr', org='other'))
    assert denied.status_code in {403, 404}


async def test_google_config_and_super_admin_capacity_contract(client):
    config = await client.get('/api/auth/google/config')
    assert config.status_code == 200
    assert isinstance(config.json()['enabled'], bool)
    capacity = await client.get('/api/diagnostics/capacity', headers=headers())
    assert capacity.status_code == 200, capacity.text
    assert isinstance(capacity.json()['enabled'], bool)
    assert (await client.get('/api/diagnostics/capacity', headers=headers('hr'))).status_code == 403


async def test_password_reset_invalid_token_and_unknown_account(client, db, monkeypatch):
    monkeypatch.setattr(settings, 'email_dry_run', False)
    monkeypatch.setattr(settings, 'zeptomail_api_key', 'synthetic-key')
    monkeypatch.setattr(settings, 'outbox_encryption_key', 'synthetic-key')
    response = await client.post('/api/auth/reset-password-request', json={'email': 'unknown-audit@example.test', 'orgId': 'default'})
    assert response.status_code == 200
    assert set(response.json()) == {'message'}
    response = await client.post('/api/auth/reset-password', json={'token': 'invalid-audit-token-value', 'newPassword': 'Synthetic-password-20!'})
    assert response.status_code == 400
    assert await db.invitations.count_documents({}) == 0


async def test_view_as_and_session_revocation_are_scoped(client, db):
    view = await client.post('/api/auth/view-as', headers=headers(), json={'targetUserId': 'viewer', 'reason': 'Synthetic audit inspection'})
    assert view.status_code == 200, view.text
    assert view.json()['impersonating']['userId'] == 'viewer'
    assert (await client.post('/api/auth/view-as', headers=headers('hr'), json={'targetUserId': 'viewer', 'reason': 'Synthetic denied inspection'})).status_code == 403
    await db.sessions.insert_one({'sessionId': 'audit-own', 'userId': 'super_admin', 'createdAt': now(), 'expiresAt': now()+timedelta(hours=1), 'revokedAt': None})
    assert (await client.delete('/api/auth/sessions/audit-own', headers=headers('hr'))).status_code == 404
    assert (await client.delete('/api/auth/sessions/audit-own', headers=headers())).status_code == 200
    assert (await db.sessions.find_one({'sessionId': 'audit-own'}))['revokedAt'] is not None


async def test_view_as_developer_matches_signed_in_portal(client, db, monkeypatch):
    target = 'technical_interviewer'
    interview = await create(client)
    clock = now()
    monkeypatch.setattr(recruitment, 'now', lambda: clock)
    await db.recruit_profiles.insert_one({'orgId': 'default', 'userId': target,
        'reviewJobIds': ['job'], 'visibleFields': ['skills', 'assessment']})
    await db.jobs.insert_one({'orgId': 'default', 'jobId': 'another-job', 'assignedDeveloperUserId': 'another-developer'})
    view = await client.post('/api/auth/view-as', headers=headers(),
                             json={'targetUserId': target, 'reason': 'Check assigned developer portal'})
    assert view.status_code == 200, view.text
    viewing = {'Authorization': f'Bearer {view.json()["accessToken"]}'}
    signed_in = headers(target)

    for path in ['/api/recruitment/jobs', '/api/recruitment/applications?jobId=job',
                 '/api/recruitment/interviews?bucket=upcoming', '/api/recruitment/notifications',
                 '/api/auth/me', '/api/reporting/applications/app0']:
        direct = await client.get(path, headers=signed_in)
        preview = await client.get(path, headers=viewing)
        assert direct.status_code == preview.status_code == 200, (path, preview.text)
        assert direct.json() == preview.json(), path

    for auth in [signed_in, viewing]:
        capabilities = await client.get('/api/recruitment/capabilities', headers=auth)
        assert capabilities.json()['reviewJobIds'] == ['job']
        tracker = await client.get('/api/recruitment/tracker', headers=auth)
        assert tracker.json()['reviewerSummary']['assigned'] == 1
        detail = await client.get(f'/api/recruitment/interviews/{interview["interviewId"]}', headers=auth)
        assert detail.json()['candidate']['skills'] == ['Python']
        assert 'summary' not in detail.json()['candidate']

    shortlist = await client.post('/api/recruitment/applications/app1/shortlist', headers=viewing)
    assert shortlist.status_code == 403, shortlist.text
    assert (await client.post('/api/auth/logout-all', headers=viewing)).status_code == 403
    assert await db.audit_log.find_one({'action': 'user.view_as', 'actorUserId': 'super_admin', 'resourceId': target})
    assert await db.audit_log.find_one({'action': 'reports.application_history_viewed',
                                        'actorUserId': 'super_admin', 'details.impersonating': target})

    await db.users.update_one({'userId': target}, {'$set': {'isActive': False}})
    assert (await client.get('/api/recruitment/jobs', headers=viewing)).status_code == 401
