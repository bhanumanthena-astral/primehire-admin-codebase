"""Custom assessment attempt status, report sync and the report/video viewer, against a mocked PrimeHire."""
import json
from datetime import datetime, timezone
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException

from app.services import primehire_api
from app.services.custom_assessment_reports import provider_clock
from app.services.worker import run_once
from migrations.custom_assessment_reports_v2 import upgrade
from tests.test_custom_assessments import BASE, add, client, headers, linked, provider, rows  # noqa: F401 - fixtures

VIDEO = 'https://media.example.test/answer.webm'


def report(score=14):
    return {'interview_details': {'interview_id': 'x', 'round_type': 'TECHNICAL'},
        'report': {'overall_score': score, 'overall_grade': 'B', 'max_score': 20,
            'overall_result': {'technical_analysis': {'overall_score': score, 'grade': 'B', 'max_score': 20}},
            'question_wise_result': [{'id': 'question1', 'question': 'Explain the service.', 'is_result_generated': True,
                'obtained_score': score, 'max_score': 20, 'weightage': 1, 'video_url': VIDEO, 'password': 'do-not-expose',
                'result': {'transcript': 'An answer.', 'relevancy': 80, 'feedback': 'Clear.'}}]}}


class PrimeHire:
    """Status and report replies per interview ID."""
    def __init__(self, monkeypatch):
        self.status, self.reports, self.fail = {}, {}, False
        self.status_calls = self.report_calls = 0
        monkeypatch.setattr(primehire_api, 'get_interview_status', self.get_status)
        monkeypatch.setattr(primehire_api, 'get_report_envelope', self.get_report)

    async def get_status(self, *, interview_id, timeout_s=30):
        self.status_calls += 1
        if self.fail:
            raise primehire_api.UpstreamError('down')
        return self.status.get(interview_id, {'started': False, 'submitted': False, 'reportAvailable': False})

    async def get_report(self, *, interview_id, timeout_s=60):
        self.report_calls += 1
        return self.reports.get(interview_id)


@pytest.fixture
def primehire(monkeypatch):
    return PrimeHire(monkeypatch)


async def drain(db):
    count = 0
    while await run_once(db, ['custom_report_sync']):
        count += 1
    return count


def sync(client, **body):
    return client.post(f'{BASE}/JOB-1/sync', headers=headers(), json=body)


async def two_candidates(client, db):
    await linked(client, db)
    waiting = add(client, 'wait@example.test', 'Wait Person').json()
    done = add(client, 'done@example.test', 'Done Person').json()
    rows_by_key = {r['candidateKey']: r async for r in db.custom_assessment_candidates.find({})}
    return waiting['candidateKey'], done['candidateKey'], rows_by_key


@pytest.mark.asyncio
async def test_sync_shows_status_ist_times_and_report_with_video(client, db, provider, primehire, monkeypatch):
    waiting, done, stored = await two_candidates(client, db)
    interview = stored[done]['interviewId']
    primehire.status[interview] = {'started': True, 'submitted': True, 'reportAvailable': True,
        'startedAt': '2026-12-18 18:26:53.400970', 'submittedAt': '2026-12-18 18:35:18.469366'}
    primehire.reports[interview] = report()

    first = {r['candidateKey']: r for r in rows(client)['items']}
    assert first[done]['attemptState'] == 'not_started' and not first[done]['reportReady'] and first[done]['syncedAt'] is None
    assert client.get(f'{BASE}/candidates/{done}/report', headers=headers()).status_code == 409

    result = sync(client)
    assert result.status_code == 200 and result.json() == {'queued': 2, 'hasMore': False}
    assert await drain(db) == 2
    listed = {r['candidateKey']: r for r in rows(client)['items']}
    assert listed[waiting]['attemptState'] == 'not_started' and listed[waiting]['reportStatus'] == 'Not Started'
    row = listed[done]
    assert row['attemptState'] == 'submitted' and row['reportReady'] and row['reportStatus'] == 'Completed'
    # PrimeHire's zone-free times are its IST clock: 18:26 IST is 12:56 UTC.
    assert row['attemptStartedAt'].startswith('2026-12-18T12:56:53') and row['attemptSubmittedAt'].startswith('2026-12-18T13:05:18')
    assert primehire.report_calls == 1  # The waiting candidate's report is never requested.

    response = client.get(f'{BASE}/candidates/{done}/report', headers=headers())
    assert response.status_code == 200 and response.headers['cache-control'] == 'no-store'
    body = response.json()
    assert body['metadata']['candidateName'] == 'Done Person' and body['metadata']['version'] == 1
    assert body['metadata']['roundCompletedAt'].startswith('2026-12-18T13:05:18')
    assert body['content']['viewReport']['report']['questionWiseResult'][0]['obtainedScore'] == 14
    assert body['content']['questions'][0]['mediaReference'] == 'q1'
    text = json.dumps(body)
    assert VIDEO not in text and 'do-not-expose' not in text and 'media' not in body['content']

    from app.api import reporting as reporting_api
    validate = AsyncMock()
    monkeypatch.setattr(reporting_api, 'validate_media_url', validate)
    video = client.get(f'{BASE}/candidates/{done}/report/media-url/q1', headers=headers())
    assert video.status_code == 200 and video.json() == {'url': VIDEO} and video.headers['cache-control'] == 'no-store'
    validate.assert_awaited_once_with(VIDEO)
    assert client.get(f'{BASE}/candidates/{done}/report/media-url/q9', headers=headers()).status_code == 404
    assert client.get(f'{BASE}/candidates/{done}/report/media-url/bad%20ref', headers=headers()).status_code == 404
    validate.side_effect = HTTPException(409, 'This video is not available right now.')
    assert client.get(f'{BASE}/candidates/{done}/report/media-url/q1', headers=headers()).status_code == 409

    actions = [r['action'] async for r in db.audit_log.find({})]
    assert {'custom_assessment.sync_requested', 'custom_assessment.report_captured',
            'custom_assessment.report_viewed', 'custom_assessment.video_viewed'} <= set(actions)
    audits = json.dumps([r async for r in db.audit_log.find({})], default=str)
    assert VIDEO not in audits and 'done@example.test' not in audits


@pytest.mark.asyncio
async def test_sync_is_deduplicated_versions_only_on_change_and_stale_only(client, db, provider, primehire):
    _, done, stored = await two_candidates(client, db)
    interview = stored[done]['interviewId']
    primehire.status[interview] = {'started': True, 'submitted': True, 'reportAvailable': True}
    primehire.reports[interview] = report()
    assert sync(client).json()['queued'] == 2
    assert sync(client).json()['queued'] == 2  # Still pending: the same two jobs, not new ones.
    assert await db.background_jobs.count_documents({'kind': 'custom_report_sync'}) == 2
    await drain(db)
    assert sync(client, onlyStale=True).json()['queued'] == 0  # Synced moments ago.

    assert sync(client).json()['queued'] == 2  # The button re-runs finished jobs.
    assert await db.background_jobs.count_documents({'kind': 'custom_report_sync'}) == 2
    await drain(db)
    assert (await db.custom_assessment_reports.find_one({'candidateKey': done}))['version'] == 1  # Unchanged report.

    primehire.reports[interview] = report(score=18)
    sync(client)
    await drain(db)
    saved = await db.custom_assessment_reports.find_one({'candidateKey': done})
    assert saved['version'] == 2 and await db.custom_assessment_reports.count_documents({}) == 1
    body = client.get(f'{BASE}/candidates/{done}/report', headers=headers()).json()
    assert body['metadata']['version'] == 2
    assert body['content']['viewReport']['report']['questionWiseResult'][0]['obtainedScore'] == 18


@pytest.mark.asyncio
async def test_status_filter_and_failure_are_visible(client, db, provider, primehire):
    waiting, done, stored = await two_candidates(client, db)
    primehire.status[stored[done]['interviewId']] = {'started': True, 'submitted': True, 'reportAvailable': True}
    primehire.reports[stored[done]['interviewId']] = report()
    primehire.status[stored[waiting]['interviewId']] = {'started': True, 'submitted': False}
    sync(client)
    await drain(db)
    assert [r['candidateKey'] for r in rows(client, '?status=report_ready')['items']] == [done]
    assert [r['candidateKey'] for r in rows(client, '?status=submitted')['items']] == [done]
    assert [r['candidateKey'] for r in rows(client, '?status=in_progress')['items']] == [waiting]
    assert rows(client, '?status=not_started')['total'] == 0
    assert client.get(f'{BASE}/JOB-1/candidates?status=everyone', headers=headers()).status_code == 422
    assert client.post(f'{BASE}/JOB-1/sync', headers=headers(), json={'onlyStale': False, 'extra': 1}).status_code == 422

    primehire.fail = True
    sync(client)
    await run_once(db, ['custom_report_sync'])
    failed = [r for r in rows(client)['items'] if r['syncError']]
    assert len(failed) == 1 and 'checked again' in failed[0]['syncError']
    job = await db.background_jobs.find_one({'entityKey': failed[0]['candidateKey'], 'kind': 'custom_report_sync'})
    assert job['status'] in {'pending', 'failed'} and job['attempts'] == 1  # Retried with backoff by the worker.
    # The earlier report stays readable while PrimeHire is unreachable.
    assert client.get(f'{BASE}/candidates/{done}/report', headers=headers()).status_code == 200


@pytest.mark.asyncio
async def test_other_organisations_and_roles_cannot_reach_reports(client, db, provider, primehire):
    _, done, stored = await two_candidates(client, db)
    primehire.status[stored[done]['interviewId']] = {'started': True, 'submitted': True, 'reportAvailable': True}
    primehire.reports[stored[done]['interviewId']] = report()
    sync(client)
    await drain(db)
    for path in [f'/candidates/{done}/report', f'/candidates/{done}/report/media-url/q1']:
        assert client.get(BASE + path, headers=headers(org='other')).status_code == 404
        assert client.get(BASE + path, headers=headers(role='admin')).status_code in {401, 403}
        assert client.get(BASE + path).status_code == 401
    assert client.post(f'{BASE}/JOB-1/sync', headers=headers(org='other'), json={}).status_code == 404
    assert client.get(f'{BASE}/candidates/{done}/report', headers=headers(impersonating=True)).status_code in {401, 403}


@pytest.mark.asyncio
async def test_changed_or_missing_candidate_jobs_are_skipped(client, db, provider, primehire):
    _, done, stored = await two_candidates(client, db)
    sync(client)
    await db.custom_assessment_candidates.update_one({'candidateKey': done}, {'$set': {'interviewId': 'replaced'}})
    await drain(db)
    assert primehire.status_calls == 1  # Only the unchanged candidate reached PrimeHire.


def test_provider_clock_reads_zone_free_times_as_ist():
    assert provider_clock('2026-12-18 18:26:53') == datetime(2026, 12, 18, 12, 56, 53, tzinfo=timezone.utc)
    assert provider_clock('2026-12-18T18:26:53+00:00') == datetime(2026, 12, 18, 18, 26, 53, tzinfo=timezone.utc)
    assert provider_clock(None) is None and provider_clock('not a time') is None


@pytest.mark.asyncio
async def test_migration_dry_run_apply_twice_and_v2_only():
    import mongomock_motor
    database = mongomock_motor.AsyncMongoMockClient()['primehire_admin_v2']
    plan = await upgrade(database, dry_run=True)
    assert plan['version'] == '014_custom_assessment_reports_v2' and not plan['backfill']
    assert await database.list_collection_names() == []  # A dry run changes nothing.
    for _ in range(2):
        assert (await upgrade(database))['status'] == 'applied'
    assert (await database.custom_assessment_reports.index_information())['custom_asm_report']['unique']
    assert await database.migrations.count_documents({'version': '014_custom_assessment_reports_v2'}) == 1

    class Other:
        name = 'legacy'
    with pytest.raises(RuntimeError):
        await upgrade(Other())
