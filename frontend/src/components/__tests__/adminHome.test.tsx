import {fireEvent, render, screen} from '@testing-library/react';
import {expect, it, vi} from 'vitest';
import {AdminHome} from '../AdminHome';
import {fetchJobsPage} from '../../lib/hiringApi';
import {recruitmentRequest} from '../../lib/recruitmentApi';

vi.mock('../../lib/hiringApi', () => ({fetchJobsPage: vi.fn()}));
vi.mock('../../lib/recruitmentApi', () => ({recruitmentRequest: vi.fn()}));

it('searches the executive overview for candidates and preserves access to recruitment', async () => {
  vi.mocked(fetchJobsPage).mockResolvedValue({items:[], total:3});
  vi.mocked(recruitmentRequest).mockImplementation(async path => path === '/tracker'
    ? {total:1, interviews:[]}
    : {total:1, items:[{applicationId:'application', candidate:{name:'Alex Example'}, jobTitle:'Platform Engineer'}]});
  const navigate = vi.fn();
  const {rerender} = render(<AdminHome searchQuery=" alex+test@example.test " onNavigate={navigate}/>);
  expect(await screen.findByText('Alex Example · Platform Engineer')).toBeVisible();
  expect(recruitmentRequest).toHaveBeenCalledWith(expect.stringContaining('search=alex%2Btest%40example.test'), undefined, 'GET', expect.any(AbortSignal));
  fireEvent.click(screen.getByRole('button',{name:'View in recruitment'}));
  expect(navigate).toHaveBeenCalledWith('recruitment');
  rerender(<AdminHome searchQuery="" onNavigate={navigate}/>);
  expect(screen.queryByRole('region',{name:'Candidate search results'})).toBeNull();
  expect(screen.getByRole('heading',{name:'Manage Recruitment'})).toBeVisible();
  expect(screen.getByRole('button',{name:/Review Applications/})).toBeVisible();
  expect(screen.getByRole('button',{name:/View Assessment Results/})).toBeVisible();
  expect(screen.getByRole('button',{name:/Schedule Interviews/})).toBeVisible();
  fireEvent.click(screen.getByLabelText('About Active jobs'));
  expect(screen.getByText('Jobs currently open for hiring.')).toBeVisible();
  fireEvent.click(screen.getByLabelText('About Interviews in overview'));
  expect(screen.getByText('Interview records shown in the Recruitment overview.')).toBeVisible();
});
