from datetime import datetime, timedelta, timezone

import pytest

from app.services.interview_window import interview_window


@pytest.mark.parametrize('offset', ['+05:30', '+00:00', '-04:00'])
def test_window_preserves_instant_duration_and_documented_precision(offset):
    start = datetime.fromisoformat('2027-01-01T18:00:00+05:30')
    end = start + timedelta(minutes=30)
    zone = datetime.fromisoformat('2027-01-01T00:00:00' + offset).tzinfo
    assert interview_window(start.astimezone(zone), end.astimezone(zone)) == {
        'start_time': '2027-01-01T18:00:00.000+00:00',
        'end_time': '2027-01-01T18:30:00.000+00:00',
    }
    assert interview_window(start.astimezone(timezone.utc).replace(tzinfo=None),
                            end.astimezone(timezone.utc).replace(tzinfo=None)) == interview_window(start, end)


@pytest.mark.parametrize('end', ['2027-01-01T18:00:00+05:30', '2027-01-01T17:59:00+05:30'])
def test_invalid_window_is_rejected(end):
    with pytest.raises(ValueError):
        interview_window('2027-01-01T18:00:00+05:30', end)


@pytest.mark.parametrize('adapter', ['candidate', 'application'])
async def test_both_provider_adapters_send_exact_documented_window(monkeypatch, adapter):
    from app.services import assessment_management, candidate_management, primehire_api
    monkeypatch.setattr(assessment_management, 'provider_connection', lambda: ('https://provider.example.test', {}))
    calls = []

    class Response:
        status_code = 200
        is_success = True

        def json(self):
            return {'data': {'candidate_id': 'person', 'id': 'interview', 'url': 'https://assessment.example.test/session'}}

    class Client:
        def __init__(self, **kwargs): pass
        async def __aenter__(self): return self
        async def __aexit__(self, *args): pass
        async def post(self, url, **kwargs):
            calls.append((url, kwargs['json']))
            return Response()

    monkeypatch.setattr(primehire_api.httpx, 'AsyncClient', Client)
    start, end = '2027-01-01T18:00:00+05:30', '2027-01-01T18:30:00+05:30'
    if adapter == 'candidate':
        await candidate_management.create_provider_link(
            {'assessmentId': 'assessment', 'candidateId': 'person', 'startDate': start, 'endDate': end},
            {'roundType': 'TECHNICAL'})
    else:
        await primehire_api.create_interview(job_id='assessment', round_type='TECHNICAL',
            candidate_id='person', start_time=start, end_time=end)
    assert calls == [('https://provider.example.test/interview', {
        'job_id': 'assessment', 'round_type': 'TECHNICAL', 'candidates': [{
            'candidate_id': 'person', 'start_time': '2027-01-01T18:00:00.000+00:00',
            'end_time': '2027-01-01T18:30:00.000+00:00'}]})]


def test_late_evening_ist_deadline_keeps_its_ist_digits():
    """PrimeHire compares stored digits with the IST clock: 23:59 IST must arrive as 23:59 digits."""
    from app.services.interview_window import provider_time
    end = datetime(2026, 12, 18, 18, 29, 59, 999000, tzinfo=timezone.utc)
    assert provider_time(end) == '2026-12-18T23:59:59.999+00:00'
    assert provider_time(end.replace(tzinfo=None)) == provider_time(end)
    assert provider_time('2026-12-18T18:29:59.999Z') == provider_time(end)


def test_assessment_publication_dates_use_ist_offset():
    from types import SimpleNamespace
    from app.services.assessment_management import upstream_payload
    config = SimpleNamespace(questions=[], jobId='job', jobTitle='t', jobDescription='d', language='en', roundType='HR',
        startDate=datetime(2026, 12, 18, 4, 30, tzinfo=timezone.utc),
        endDate=datetime(2026, 12, 18, 18, 29, 59, tzinfo=timezone.utc))
    payload = upstream_payload(config)
    assert payload['start_date'] == '2026-12-18T10:00:00.000+00:00'
    assert payload['end_date'] == '2026-12-18T23:59:59.000+00:00'
