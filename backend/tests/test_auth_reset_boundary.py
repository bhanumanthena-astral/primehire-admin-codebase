import re
from datetime import timedelta
from unittest.mock import AsyncMock

import pytest
from cryptography.fernet import Fernet

from app.config import settings
from app.models.user import utcnow
from app.security.tokens import hash_token
from app.services import email_send
from tests.test_auth_api import client, mock_db, _create_test_user


async def test_production_password_reset_cannot_return_account_reset_token(client, mock_db, monkeypatch):
    user = await _create_test_user(mock_db, email='reset-boundary@example.test')
    monkeypatch.setattr(settings, 'env', 'production')
    monkeypatch.setattr(settings, 'email_dry_run', True)
    response = client.post('/api/auth/reset-password-request', json={
        'email': 'reset-boundary@example.test', 'orgId': user['orgId'],
    })
    assert response.status_code == 503
    assert 'resetUrl' not in response.json()
    assert await mock_db.invitations.count_documents({'kind': 'password_reset'}) == 0
    assert (await mock_db.users.find_one({'userId': user['userId']}))['passwordHash'] == user['passwordHash']


@pytest.fixture
def configured_mail(monkeypatch):
    monkeypatch.setattr(settings, 'env', 'production')
    monkeypatch.setattr(settings, 'password_reset_origin', 'https://portal.example.test')
    monkeypatch.setattr(settings, 'email_dry_run', False)
    monkeypatch.setattr(settings, 'zeptomail_api_key', 'synthetic-mail-key')
    monkeypatch.setattr(settings, 'outbox_encryption_key', Fernet.generate_key().decode())
    send = AsyncMock(return_value='synthetic-delivery-id')
    monkeypatch.setattr(email_send, 'send_via_zepto', send)
    return send


async def test_reset_email_and_single_use_password_update(client, mock_db, configured_mail):
    email = 'reset-delivery@example.test'
    user = await _create_test_user(mock_db, email=email)
    login = client.post('/api/auth/login', json={'email': email, 'password': 'Password123!@#'})
    assert login.status_code == 200

    request = client.post('/api/auth/reset-password-request', json={'email': email.upper(), 'orgId': user['orgId']})
    unknown = client.post('/api/auth/reset-password-request', json={'email': 'reset-unknown@example.test'})
    assert request.status_code == unknown.status_code == 200
    assert request.json() == unknown.json()
    assert set(request.json()) == {'message'}

    assert await mock_db.email_outbox.count_documents({}) == 1
    assert await email_send.recover_email_jobs(mock_db) == 1
    job = await mock_db.background_jobs.find_one({'kind': 'email_send'})
    assert await email_send.process_email_job(mock_db, job) == {'sent': 'zepto'}
    configured_mail.assert_awaited_once()
    recipient, _, _, html = configured_mail.call_args.args
    assert recipient == email
    token = re.search(r'https://portal.example.test/reset-password#token=([\w-]+)', html)[1]
    invitation = await mock_db.invitations.find_one({'userId': user['userId']})
    assert invitation['tokenHash'] == hash_token(token)
    assert (await mock_db.email_outbox.find_one({}))['payloadEncrypted'] is None

    endpoint = '/api/auth/reset-password'
    assert client.post(endpoint, json={'token': token, 'newPassword': 'short'}).status_code == 422
    assert client.post(endpoint, json={'token': token, 'newPassword': 'New-synthetic-passcode!'}).status_code == 200
    assert client.post(endpoint, json={'token': token, 'newPassword': 'Another-synthetic-passcode!'}).status_code == 400

    access = {'Authorization': f"Bearer {login.json()['accessToken']}"}
    assert client.get('/api/auth/me', headers=access).status_code == 401
    assert client.post('/api/auth/refresh', headers={'X-Refresh-Token': login.json()['refreshToken']}).status_code == 401
    assert client.post('/api/auth/login', json={'email': email, 'password': 'Password123!@#'}).status_code == 401
    assert client.post('/api/auth/login', json={'email': email, 'password': 'New-synthetic-passcode!'}).status_code == 200


async def test_reset_requires_company_id_for_shared_email_and_refuses_expired_links(client, mock_db, configured_mail):
    email = 'reset-multicompany@example.test'
    user = await _create_test_user(mock_db, email=email)
    other = await _create_test_user(mock_db, email=email)
    await mock_db.users.update_one({'userId': other['userId']}, {'$set': {'orgId': 'another-company'}})
    endpoint = '/api/auth/reset-password-request'
    missing_company = client.post(endpoint, json={'email': email})
    assert await mock_db.invitations.count_documents({}) == 0
    scoped = client.post(endpoint, json={'email': email, 'orgId': user['orgId']})
    assert scoped.json() == missing_company.json()
    invite = await mock_db.invitations.find_one({})
    assert invite['userId'] == user['userId']
    await mock_db.invitations.update_one({}, {'$set': {'expiresAt': utcnow() - timedelta(seconds=1)}})
    await email_send.recover_email_jobs(mock_db)
    job = await mock_db.background_jobs.find_one({'kind': 'email_send'})
    assert 'skipped' in await email_send.process_email_job(mock_db, job)
    configured_mail.assert_not_awaited()
    assert (await mock_db.email_outbox.find_one({}))['payloadEncrypted'] is None
