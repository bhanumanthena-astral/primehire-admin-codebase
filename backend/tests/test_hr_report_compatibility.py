from copy import deepcopy
import pytest
from app.services.report_content import presentation, generation_status
from app.services.reporting import report_view_source
from app.services.report_normalize import deep_camel, extract_scores
from tests.test_recruitment import client, headers
from tests.test_reporting_module import capture


def hr_report(evaluated=True):
    return {'interview_details': {'round_type': 'HR'}, 'faceapi_violations': {
        'ideal_environment': 226, 'multiple_faces_detected': 0, 'tab_switching': 0},
        'report': {'overall_result': {
            'personality_insights': {'short_bio': 'Provider biography', 'strengths': ['Teamwork'], 'interest': ['Adaptable']} if evaluated else None,
            'communication_analysis': {'overall_score': 50, 'fluency': 63} if evaluated else None,
            'interview_analysis': {'confidence': 48} if evaluated else None,
            'hr_competency_analysis': {'teamwork': 56, 'leadership': 0} if evaluated else None,
            'vils_competency_analysis': {'learning_ability': 40} if evaluated else None},
            'question_wise_result': [{'id': 'q1', 'question': 'Tell us about teamwork.', 'type': 'SPEAK_TO_ANSWER',
                'video_url': 'https://media.example.test/answer.webm', 'is_result_generated': evaluated,
                'message': 'Result generated successfully' if evaluated else 'This response cannot be evaluated. It can be due to insufficient data.',
                'result': {'transcript': 'An example answer.', 'interview_analysis': {
                    'confidence': 48, 'summary': 'Provider summary', 'take_away': ['Collaborates'],
                    'negative_point': ['Needs clarity']}} if evaluated else None}]}}


@pytest.mark.parametrize('round_type', ['HR', 'BASIC', 'MIXED'])
@pytest.mark.parametrize('evaluated', [True, False])
def test_hr_and_mixed_basic_accept_evaluated_and_unavailable_results(round_type, evaluated):
    payload = hr_report(evaluated)
    payload['interview_details']['round_type'] = round_type
    original = deepcopy(payload)
    content = presentation(payload, round_type)
    assert content['schemaSupported'] and len(content['questions']) == 1
    assert content['overview']['value'] is None
    assert content['media']['q1'].endswith('answer.webm')
    assert content['proctoring']['environment'] == 226
    assert content['proctoring']['facesDetected'] == 0
    assert generation_status(payload, content, submitted=True) == ('Completed' if evaluated else 'Failed')
    if evaluated:
        assert content['hrAnalysis']['hrCompetencyAnalysis']['leadership'] == 0
        assert content['questions'][0]['aiAnalysis'] == 'Provider summary'
        assert content['questions'][0]['strengths'] == ['Collaborates']
        assert content['questions'][0]['areasForImprovement'] == ['Needs clarity']
        assert extract_scores(deep_camel(payload))['confidence'] == 48
    else:
        assert content['questions'][0]['status'] == 'Unable to evaluate'
        assert content['questions'][0]['score'] is None
    view = report_view_source(payload)
    assert view['report']['overallResult']['hrCompetencyAnalysis'] == content['hrAnalysis']['hrCompetencyAnalysis']
    assert 'videoUrl' not in str(view)
    assert payload == original


def test_camel_case_envelope_and_partially_evaluated_report():
    payload = hr_report()
    payload['report']['question_wise_result'] += hr_report(False)['report']['question_wise_result']
    wrapped = {'data': deep_camel(payload)}
    content = presentation(wrapped, 'HR')
    assert len(content['questions']) == 2
    assert generation_status(wrapped, content, submitted=True) == 'Partial'


async def test_historical_hr_report_recovers_evidence_and_authorized_media(client, db, monkeypatch):
    from unittest.mock import AsyncMock
    from app.api import reporting as api
    payload = hr_report(False)
    payload['interview_details'].update(interview_id='attempt0', candidate_id='provider0', job_id='ASSESSMENT')
    row = await capture(db, payload, submitted=True)
    # Simulate an HR version captured by the older unsupported-schema adapter.
    await db.report_versions.update_one({'reportId': row['reportId']}, {'$set': {
        'content.schemaSupported': False, 'content.questions': [], 'content.media': {}}})
    response = await client.get('/api/reporting/reports/' + row['reportId'], headers=headers())
    assert response.status_code == 200, response.text
    detail = response.json()
    assert detail['content']['schemaSupported']
    assert detail['content']['questions'][0]['status'] == 'Unable to evaluate'
    assert len(detail['content']['viewReport']['report']['questionWiseResult']) == 1
    assert 'media.example.test' not in str(detail)
    monkeypatch.setattr(api, 'validate_media_url', AsyncMock())
    path = '/api/reporting/reports/' + row['reportId'] + '/media-url/q1?version=1'
    assert (await client.get(path, headers=headers(org='other'))).status_code == 404
    assert (await client.get(path, headers=headers())).json()['url'].endswith('answer.webm')
