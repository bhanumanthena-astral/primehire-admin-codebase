"""Candidate Management browser fixture; synthetic data, no external calls."""
import sys
from pathlib import Path
from contextlib import asynccontextmanager
from datetime import timedelta
sys.path.insert(0,str(Path(__file__).parent))
import e2e_server as base
from cryptography.fernet import Fernet
from app.config import settings
from app.models.recruitment import now
from app.models.candidate_management import INDEXES
from app.services import candidate_management as service

settings.mongodb_database='primehire_admin_v2'
settings.outbox_encryption_key=Fernet.generate_key().decode()
settings.allowed_origins='http://127.0.0.1:4177'

async def fake_provider(row,assessment):
    return {'link':'https://assessment.example.test/opaque-session','interviewId':'fixture-only','password':'Fixture-code-only'}
service.create_provider_link=fake_provider
from app.services import custom_assessments
async def fake_custom_provider(row,assessment,*,adopt_existing=False): return await fake_provider(row,assessment)
custom_assessments.create_provider_link=fake_custom_provider
# Every fixture candidate has written the assessment; its report has one question.
from app.services import custom_assessment_reports, primehire_api
synced=[]
async def fake_status(*,interview_id,timeout_s=30):
    if not synced:return {'started':True,'submitted':False,'reportAvailable':False}
    return {'started':True,'submitted':True,'reportAvailable':True,'startedAt':'2026-12-18 18:26:53','submittedAt':'2026-12-18 18:35:18'}
async def fake_report(*,interview_id,timeout_s=60):
    return {'report':{'overall_score':14,'overall_grade':'B','max_score':20,
        'overall_result':{'technical_analysis':{'overall_score':14,'grade':'B','max_score':20}},
        'question_wise_result':[{'id':'q_1','question':'Explain Python','is_result_generated':True,'obtained_score':14,
            'max_score':20,'weightage':100,'result':{'transcript':'Synthetic fixture answer.','relevancy':80,'feedback':'Clear.'}}]}}
primehire_api.get_interview_status=fake_status
primehire_api.get_report_envelope=fake_report
async def fake_reschedule(*,interview_id,start_time,end_time,timeout_s=30):pass
primehire_api.reschedule_interview=fake_reschedule
_queue_sync=custom_assessment_reports.queue_sync
async def queue_and_run(db,user,assessment_id,*,only_stale=False):
    """No worker runs in this fixture: finish the queued jobs before answering."""
    from app.services.worker import run_once
    if not only_stale:synced.append(True)
    result=await _queue_sync(db,user,assessment_id,only_stale=only_stale)
    while await run_once(db,['custom_report_sync']):pass
    return result
custom_assessment_reports.queue_sync=queue_and_run

@asynccontextmanager
async def lifespan(app):
    async with base.lifespan(app):
        from app.api.directory import _db
        app.dependency_overrides[_db]=lambda:base.db
        for collection,entries in INDEXES.items():
            for keys,options in entries: await base.db[collection].create_index(keys,**options)
        job=await base.db['jobs'].find_one({'assigneeUserId':'browser-hr'})
        for i in range(23):
            await base.db['applicants'].insert_one({'orgId':'default','applicantId':f'browser-person-{i:02}',
                'name':'Synthetic Candidate '+chr(65+i),'email':f'fixture{i}@example.test','phone':f'98765432{i:02}',
                'phoneDigits':[f'98765432{i:02}'],'createdAt':now()-timedelta(minutes=i),'profile':{
                    'skills':['Python','SQL'],'experienceYears':4.25,'currentDesignation':'Backend Engineer',
                    'currentLocation':'Hyderabad','summary':'Builds reliable services.'},'allowedUserIds':['browser-viewer'] if i==0 else []})
            await base.db['applications'].insert_one({'orgId':'default','applicantId':f'browser-person-{i:02}',
                'applicationId':f'browser-app-{i:02}','jobId':job['jobId'],'createdAt':now(),'currentStage':'SHORTLISTED'})
        await base.db['assessments'].insert_one({'orgId':'default','jobId':'BROWSER-ASSESS','jobTitle':'Browser Technical Assessment',
            'createdBy':'browser-admin','allowedUserIds':['browser-hr'],'publicationState':'published','isActive':True,
            'roundType':'TECHNICAL','language':'ENGLISH','windowStart':now()-timedelta(days=1),'windowEnd':now()+timedelta(days=10),
            'questions':[{'id':'q_1','text':'Explain Python','type':'SPEAK_TO_ANSWER','maxDuration':120,'maxScore':10,'weightage':100,'referenceAnswer':'A programming language'}]})
        yield
base.app.router.lifespan_context=lifespan
if __name__=='__main__':
    import uvicorn
    uvicorn.run(base.app,host='127.0.0.1',port=8006)
