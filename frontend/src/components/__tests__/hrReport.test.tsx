import {fireEvent,render,screen,waitFor} from '@testing-library/react';
import {expect,it} from 'vitest';
import {normalizeReport} from '../../utils/normalizeReport';
import RoundReport from '../report/RoundReport';
import QuestionReview from '../report/QuestionReview';

const payload={interview_details:{round_type:'HR'},report:{overall_result:{
  personality_insights:{short_bio:'Provider biography',interest:['Adaptable']},
  communication_analysis:{overall_score:50,fluency:63},interview_analysis:{confidence:48},
  hr_competency_analysis:{leadership:0},vils_competency_analysis:{learning_ability:40}},
  question_wise_result:[{id:'q1',question:'Tell us about teamwork.',type:'SPEAK_TO_ANSWER',is_result_generated:true,
    result:{transcript:'A supplied answer',interview_analysis:{confidence:48,summary:'Provider summary',take_away:['Collaborates'],negative_point:['Needs clarity']}}}]}};

it('shows HR competencies and personality with provider confidence and no invented overall score',()=>{
  const report=normalizeReport(payload)!;
  expect(report.overall.overallScore).toBeNull();
  expect(report.overall.confidenceScore).toBe(48);
  render(<RoundReport report={report} insights={{strengths:[],improvements:[],recommendations:[]} as any}/>);
  expect(screen.getByRole('region',{name:'HR competencies'})).toHaveTextContent('Leadership0');
  expect(screen.getByText('Provider biography')).toBeVisible();
  expect(screen.queryByRole('button',{name:/Technical depth/})).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button',{name:/Question by question/}));
  fireEvent.click(screen.getByRole('button',{name:'evaluated',exact:true}));
  expect(screen.queryByText('No questions match this filter.')).not.toBeInTheDocument();
});

it('shows question summaries, takeaways and concerns in evaluation',async()=>{
  render(<QuestionReview questions={normalizeReport(payload)!.questions} selectedIndex={0} onSelect={()=>{}}/>);
  fireEvent.click(screen.getByRole('tab',{name:'Evaluation'}));
  await waitFor(()=>expect(screen.getByText('Provider summary',{selector:'span'})).toBeVisible());
  expect(screen.getByText('Collaborates')).toBeVisible();
  expect(screen.getByText('Needs clarity')).toBeVisible();
});

it('supports Basic nested technical and HR sections together',()=>{
  const report=normalizeReport({...payload,interview_details:{round_type:'BASIC'},report:{...payload.report,overall_result:{...payload.report.overall_result,technical_analysis:{overall_score:75}}}})!;
  expect(report.overall.overallScore).toBe(75);
  expect(report.overall.communication?.overall_score).toBe(50);
  render(<RoundReport report={report} insights={{strengths:[],improvements:[],recommendations:[]} as any}/>);
  expect(screen.getByRole('region',{name:'VILS competencies'})).toBeVisible();
  expect(screen.getByRole('button',{name:/Technical depth/})).toBeVisible();
});
