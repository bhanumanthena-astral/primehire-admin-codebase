import {fireEvent,render,screen,waitFor,within} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import {InteractiveStoredReport} from '../report/InteractiveStoredReport';
import ReportShell from '../report/ReportShell';
import {reportingResponse} from '../../lib/reportingApi';
vi.mock('../../lib/reportingApi',()=>({reportingResponse:vi.fn()}));
const source={interviewDetails:{roundType:'TECHNICAL',jobId:'job',candidateId:'candidate'},report:{
 overallResult:{technicalAnalysis:{overallScore:73},interviewAnalysis:{confidenceScore:82},communicationAnalysis:{overallScore:62,fluency:65}},
 questionWiseResult:[1,2].map(i=>({id:'q'+i,question:'Question '+i,obtainedScore:7,maxScore:10,isResultGenerated:true,
 result:{transcript:'Response '+i,technicalAnalysis:{overallScore:71},interviewAnalysis:{confidenceScore:84},communicationAnalysis:{fluency:68}}}))}};
const content:any={schemaSupported:true,viewReport:source,assessmentQuestions:[],questions:[1,2].map(i=>({reference:'q'+i,mediaReference:'q'+i}))};
const metadata:any={reportId:'preserved',candidateName:'Asha',candidateId:'candidate',jobId:'job',jobTitle:'Engineer',roundId:'round',roundType:'TECHNICAL',version:3,status:'Completed'};
beforeEach(()=>{
 vi.stubGlobal('IntersectionObserver',class {observe(){} disconnect(){}});
 vi.mocked(reportingResponse).mockReset().mockImplementation(async path=>new Response(JSON.stringify({url:'https://media.example/'+(path.includes('/q2?')?'q2':'q1')+'.webm'})));
 URL.createObjectURL=vi.fn();
});
it('uses the same Admin report summary and controls without opening any videos',async()=>{
 const admin=render(<ReportShell candidate={{name:'Asha',email:'',reportStatus:'GENERATED'} as any} assessment={{roundType:'TECHNICAL',jobTitle:'Engineer',questions:[]} as any} data={source} onClose={()=>{}}/>);
 const summary=screen.getByRole('region',{name:'Round summary'}).textContent;
 const controls=screen.getByRole('navigation',{name:'Report views'}).textContent;
 admin.unmount();
 render(<InteractiveStoredReport content={content} metadata={metadata}/>);
 expect((await screen.findByRole('region',{name:'Round summary'})).textContent).toBe(summary);
 expect(screen.getByRole('navigation',{name:'Report views'}).textContent).toBe(controls);
 expect(reportingResponse).not.toHaveBeenCalled();
 expect(screen.queryByRole('button',{name:'Download PDF'})).not.toBeInTheDocument();
 expect(screen.queryByText('Stored evidence and question recordings')).not.toBeInTheDocument();
});
it('preserves question analysis and loads only the selected question URL for this version',async()=>{
 render(<InteractiveStoredReport content={content} metadata={metadata}/>);
 fireEvent.click(await screen.findByRole('button',{name:/Question by question/}));
 expect(await screen.findByLabelText('Authorized question video')).toHaveAttribute('src','https://media.example/q1.webm');
 expect(reportingResponse).toHaveBeenCalledTimes(1);
 fireEvent.click(screen.getByRole('tab',{name:'Evaluation'}));
 expect(screen.getByText('Technical:').parentElement).toHaveTextContent('71');
 expect(screen.getByText('Confidence:').parentElement).toHaveTextContent('84');
 fireEvent.click(screen.getByRole('button',{name:/Q2 Question 2/}));
 await waitFor(()=>expect(screen.getByLabelText('Authorized question video')).toHaveAttribute('src','https://media.example/q2.webm'));
 expect(reportingResponse).toHaveBeenCalledTimes(2);
 expect(reportingResponse).toHaveBeenLastCalledWith('/reports/preserved/media-url/q2?version=3',undefined,expect.any(AbortSignal));
 expect(screen.getAllByLabelText('Authorized question video')).toHaveLength(1);
 expect(URL.createObjectURL).not.toHaveBeenCalled();
});
