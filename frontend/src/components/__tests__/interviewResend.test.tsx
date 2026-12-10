import React from 'react';
import {beforeEach,expect,it,vi} from 'vitest';
import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {InterviewDialog} from '../recruitment/InterviewDialog';
import {InterviewCandidateCard} from '../recruitment/InterviewCandidateCard';
import {recruitmentRequest} from '../../lib/recruitmentApi';
vi.mock('../../lib/recruitmentApi',async original=>({...await original<any>(),recruitmentRequest:vi.fn()}));
vi.mock('../report/PreviousRoundReport',()=>({PreviousRoundReport:()=>null}));
const row:any={interviewId:'interview',applicationId:'application',interviewerId:'reviewer',interviewerName:'Assigned Developer',round:'technical',
  status:'scheduled',revision:2,startsAt:'2026-12-14T13:10:00Z',endsAt:'2026-12-14T13:30:00Z',serverTime:'2026-12-10T08:00:00Z',
  candidate:{name:'Synthetic Candidate'},application:{currentStage:'ROUND1_SCHEDULED'},job:{},jobTitle:'Backend Engineer',
  canReview:false,canManage:true,emailStatus:[]};
beforeEach(()=>{vi.clearAllMocks();vi.mocked(recruitmentRequest).mockResolvedValue(row);});
it('sends the current details again with the interview revision and a reason',async()=>{
  render(<InterviewDialog initial={{...row,deliveryError:'Check email configuration'}} onClose={vi.fn()} onChanged={vi.fn()} onReschedule={vi.fn()}/>);
  fireEvent.click(screen.getByRole('tab',{name:'Schedule & delivery'}));
  expect(screen.getByRole('alert')).toHaveTextContent('Check email configuration');
  fireEvent.click(screen.getByRole('button',{name:'Send details again'}));
  fireEvent.change(screen.getByLabelText('Action reason'),{target:{value:'Wrong time in email'}});
  fireEvent.click(screen.getByRole('button',{name:'Confirm'}));
  await waitFor(()=>expect(recruitmentRequest).toHaveBeenCalledWith('/interviews/interview/resend-details',{expectedRevision:2,reason:'Wrong time in email'}));
});
it('shows managers who the interviewer is, and the IST time',()=>{
  const {rerender}=render(<InterviewCandidateCard row={row} onOpen={vi.fn()} onRoadmap={vi.fn()}/>);
  expect(screen.getByText('Assigned Developer')).toBeVisible();
  expect(screen.getByText(/6:40\s?pm IST/i)).toBeVisible();
  rerender(<InterviewCandidateCard row={{...row,canManage:false}} onOpen={vi.fn()} onRoadmap={vi.fn()}/>);
  expect(screen.queryByText('Assigned Developer')).not.toBeInTheDocument();
});
