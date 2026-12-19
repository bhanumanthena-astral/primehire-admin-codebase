import {lazy, Suspense} from 'react';
import type {ReportContent, ReportMetadata} from '../../lib/reportingApi';
import type {AssessmentProfile, Candidate} from '../../types';
import {asJobId, asLocalCandidateId} from '../../lib/primehireIds';
import {StoredReportEvidence, QuestionVideo, type VideoLoader} from './StoredReportEvidence';

const ReportShell = lazy(() => import('./ReportShell'));

export function InteractiveStoredReport({content,metadata,canExport=false,onClose=()=>window.history.back(),loadVideo}:{content:ReportContent;metadata:ReportMetadata;canExport?:boolean;onClose?:()=>void;loadVideo?:VideoLoader}) {
  if (!content.schemaSupported) return <StoredReportEvidence content={content} reportId={metadata.reportId} version={metadata.version} loadVideo={loadVideo}/>;
  if (!content.viewReport) return <p role="status">This report needs to be loaded again. Please refresh the page.</p>;
  const candidate:Candidate={id:asLocalCandidateId(metadata.candidateId),assessmentId:metadata.roundId,
    name:metadata.candidateName,email:'',phone:'',startTime:'',endTime:'',link:null,password:null,
    assignedDate:null,submittedDate:metadata.roundCompletedAt??null,status:'ACTIVE',
    reportStatus:metadata.status==='Completed'?'GENERATED':null};
  const assessment:AssessmentProfile={id:metadata.roundId,jobId:asJobId(metadata.jobId),jobTitle:metadata.jobTitle,
    jobDescription:'',language:'',roundType:metadata.roundType as AssessmentProfile['roundType'],
    questions:(content.assessmentQuestions??[]) as unknown as AssessmentProfile['questions'],
    isActive:true,createdAt:'',deactivatedAt:null};
  return <Suspense fallback={<p role="status">Loading report…</p>}>
    <ReportShell key={`${metadata.reportId}:${metadata.version}`} candidate={candidate} assessment={assessment}
      data={content.viewReport} onClose={onClose} canExport={canExport}
      renderVideo={question=><QuestionVideo key={question.key} reportId={metadata.reportId} version={metadata.version}
        reference={content.questions[question.index-1]?.mediaReference??null} load={loadVideo}/>}/>
  </Suspense>;
}
