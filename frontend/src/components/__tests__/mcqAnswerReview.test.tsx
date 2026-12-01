import {fireEvent,render,screen,within,waitFor} from '@testing-library/react';
import {beforeEach,expect,it,vi} from 'vitest';
import McqAnswerReview from '../report/McqAnswerReview';
import {normalizeMcq} from '../../utils/mcqReport';
import {QuestionVideo} from '../report/StoredReportEvidence';
import {reportingResponse} from '../../lib/reportingApi';
vi.mock('../../lib/reportingApi',()=>({reportingResponse:vi.fn()}));
beforeEach(()=>{
 vi.mocked(reportingResponse).mockReset();
 URL.createObjectURL=vi.fn(()=> 'blob:authorized-video');URL.revokeObjectURL=vi.fn();
});
it('shows all options and explicit labels for incorrect answers',()=>{
 render(<McqAnswerReview result={normalizeMcq({options:['Google','OpenAI'],option_id:'A',correct_option_id:'B',is_result_generated:true})}/>);
 const options=within(screen.getByRole('list',{name:'Answer options'})).getAllByRole('listitem');
 expect(options).toHaveLength(2);
 expect(options[0]).toHaveClass('bg-rose-50');expect(options[1]).toHaveClass('bg-emerald-50');
 expect(screen.getByText('Candidate’s selection')).toBeVisible();expect(screen.getByText('Correct answer')).toBeVisible();
});
it('keeps pending results neutral even when a correct ID is present',()=>{
 render(<McqAnswerReview result={normalizeMcq({options:['One','Two'],optionId:'A',correctOptionId:'A'})}/>);
 expect(screen.getByText('Awaiting evaluation')).toBeVisible();
 expect(screen.queryByText('Selected · Correct answer')).not.toBeInTheDocument();
 expect(screen.getByText('This answer has not been evaluated yet.')).toBeVisible();
});
it('uses the authorized URL directly without a Blob download',async()=>{
 vi.mocked(reportingResponse).mockResolvedValue(new Response(JSON.stringify({url:'https://media.example/video.webm'})));
 render(<QuestionVideo reportId="report" version={3} reference="q1"/>);
 const video=await screen.findByLabelText('Authorized question video');
 expect(video).toHaveAttribute('src','https://media.example/video.webm');
 expect(video).toHaveAttribute('preload','metadata');
 expect(video).not.toHaveAttribute('autoplay');
 expect(reportingResponse).toHaveBeenCalledWith('/reports/report/media-url/q1?version=3',undefined,expect.any(AbortSignal));
 expect(URL.createObjectURL).not.toHaveBeenCalled();
});
it('shows authorization failures and allows retry without downloading video bytes',async()=>{
 vi.mocked(reportingResponse).mockRejectedValue(new Error('Forbidden'));
 render(<QuestionVideo reportId="report" version={3} reference="q1"/>);
 expect(await screen.findByRole('alert')).toHaveTextContent('Forbidden');
 expect(reportingResponse).toHaveBeenCalledTimes(1);
 vi.mocked(reportingResponse).mockResolvedValue(new Response(JSON.stringify({url:'https://media.example/retry.webm'})));
 fireEvent.click(screen.getByRole('button',{name:'Retry video'}));
 expect(await screen.findByLabelText('Authorized question video')).toHaveAttribute('src','https://media.example/retry.webm');
});
it('clears the old recording and aborts its lookup when the version changes',async()=>{
 vi.mocked(reportingResponse).mockImplementation(async()=>new Response(JSON.stringify({url:'https://media.example/video.webm'})));
 const view=render(<QuestionVideo reportId="report" version={1} reference="q1"/>);
 await screen.findByLabelText('Authorized question video');
 const signal=vi.mocked(reportingResponse).mock.calls[0][2];
 view.rerender(<QuestionVideo reportId="report" version={2} reference="q1"/>);
 expect(signal?.aborted).toBe(true);
 expect(screen.queryByLabelText('Authorized question video')).not.toBeInTheDocument();
 await screen.findByLabelText('Authorized question video');
 expect(reportingResponse).toHaveBeenLastCalledWith('/reports/report/media-url/q1?version=2',undefined,expect.any(AbortSignal));
 expect(URL.createObjectURL).not.toHaveBeenCalled();
});
it('does not request a URL when no recording exists',()=>{
 render(<QuestionVideo reportId="report" version={1} reference={null}/>);
 expect(reportingResponse).not.toHaveBeenCalled();
});
