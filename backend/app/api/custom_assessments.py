"""Super Admin only: link an assessment, generate candidate access, email it, follow attempts and reports."""
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response

from ..api.assessment_management import database
from ..schemas.custom_assessments import ChangeDates, GenerateCandidate, LinkAssessment, SendEmails, SyncReports
from ..security.deps import require_super_admin
from ..security.rate_limit import limiter
from ..services import custom_assessment_dates as dates, custom_assessment_reports as reports, custom_assessments as service


def owner(response: Response, user=Depends(require_super_admin)):
    if user.impersonating:
        raise HTTPException(403, 'Stop viewing as another person to use this page')
    response.headers['Cache-Control'] = 'no-store'
    return user


def writer(user=Depends(owner)):
    budget = limiter.check(f'custom-assessments:{user.org_id}:{user.user_id}', 60, 60)
    if not budget.allowed:
        raise HTTPException(429, 'Too many requests. Please wait a moment and try again.', headers={'Retry-After': str(budget.retry_after)})
    return user


router = APIRouter(prefix='/api/custom-assessments', tags=['custom-assessments'])


@router.get('')
async def links(skip: int = Query(0, ge=0), limit: int = Query(20, ge=1, le=100), user=Depends(owner), db=Depends(database)):
    return await service.links(db, user, skip, limit)


@router.post('')
async def link(payload: LinkAssessment, user=Depends(writer), db=Depends(database)):
    return await service.link(db, user, payload.assessmentId)


@router.get('/available')
async def available(search: str = Query('', max_length=100), skip: int = Query(0, ge=0), limit: int = Query(20, ge=1, le=100),
    user=Depends(owner), db=Depends(database)):
    return await service.available(db, user, search.strip(), skip, limit)


@router.get('/{assessment_id}/candidates')
async def candidates(assessment_id: str, skip: int = Query(0, ge=0), limit: int = Query(20, ge=1, le=100),
    status: Literal['not_started', 'in_progress', 'submitted', 'report_ready'] | None = None,
    user=Depends(owner), db=Depends(database)):
    return await service.listing(db, user, assessment_id, skip, limit, status)


@router.post('/{assessment_id}/candidates')
async def generate(assessment_id: str, payload: GenerateCandidate, user=Depends(writer), db=Depends(database)):
    return await service.generate(db, user, assessment_id, payload)


@router.get('/{assessment_id}/sendable')
async def sendable(assessment_id: str, user=Depends(owner), db=Depends(database)):
    return await service.sendable(db, user, assessment_id)


@router.post('/{assessment_id}/send-emails')
async def send_emails(assessment_id: str, payload: SendEmails, user=Depends(writer), db=Depends(database)):
    return await service.send(db, user, assessment_id, payload.candidateKeys)


@router.post('/candidates/{candidate_key}/retry')
async def retry(candidate_key: str, user=Depends(writer), db=Depends(database)):
    return await service.retry(db, user, candidate_key)


@router.post('/candidates/{candidate_key}/reveal')
async def reveal(candidate_key: str, user=Depends(writer), db=Depends(database)):
    return await service.reveal(db, user, candidate_key)


@router.put('/candidates/{candidate_key}/dates')
async def change_dates(candidate_key: str, payload: ChangeDates, user=Depends(writer), db=Depends(database)):
    return await dates.change_dates(db, user, candidate_key, payload)


@router.post('/candidates/{candidate_key}/dates/email')
async def email_dates(candidate_key: str, user=Depends(writer), db=Depends(database)):
    return await dates.email_dates(db, user, candidate_key)


@router.post('/{assessment_id}/sync')
async def sync(assessment_id: str, payload: SyncReports, user=Depends(writer), db=Depends(database)):
    return await reports.queue_sync(db, user, assessment_id, only_stale=payload.onlyStale)


@router.get('/candidates/{candidate_key}/report')
async def report(candidate_key: str, user=Depends(owner), db=Depends(database)):
    return await reports.read_report(db, user, candidate_key)


@router.get('/candidates/{candidate_key}/report/media-url/{question_reference}')
async def report_media(candidate_key: str, question_reference: str, user=Depends(writer), db=Depends(database)):
    return await reports.media_url(db, user, candidate_key, question_reference)
