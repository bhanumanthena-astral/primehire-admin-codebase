import {render, screen} from '@testing-library/react';
import {it, expect, vi} from 'vitest';
import Dashboard from '../Dashboard';

vi.mock('../../lib/authContext', () => ({useAuth: () => ({user: {name: 'Tester'}})}));

const assessments = [
  {id: 'basic', jobTitle: 'Support', roundType: 'BASIC', isActive: true, createdAt: '2026-01-01'},
  {id: 'technical', jobTitle: 'Engineer', roundType: 'TECHNICAL', isActive: true, createdAt: '2026-01-01'},
] as any;
const candidates = [
  {id: 'a', assessmentId: 'basic', name: 'Alice', email: 'alice@example.test', status: 'ACTIVE', reportStatus: 'GENERATED', link: null},
  {id: 'b', assessmentId: 'technical', name: 'Bob', email: 'bob@example.test', status: 'ACTIVE', reportStatus: null, link: null},
] as any;

it('applies overview round, report and candidate search filters to visible results', () => {
  const {rerender} = render(<Dashboard assessments={assessments} candidates={candidates} filterRound="BASIC" filterStatus="GENERATED" searchQuery="alice" onNavigate={vi.fn()}/>);
  expect(screen.getByRole('region', {name: 'Overview filter results'})).toHaveTextContent('1 of 2 candidates');
  expect(screen.getByRole('region', {name: 'Overview filter results'})).toHaveTextContent('Alice · Support');
  rerender(<Dashboard assessments={assessments} candidates={candidates} filterRound="BASIC" filterStatus="PENDING" searchQuery="alice" onNavigate={vi.fn()}/>);
  expect(screen.getByRole('region', {name: 'Overview filter results'})).toHaveTextContent('0 of 2 candidates');
});

it('keeps a candidate visible when no round is selected even without a matching assessment', () => {
  render(<Dashboard assessments={[]} candidates={[{...candidates[0], assessmentId: 'missing'}]} searchQuery="alice" onNavigate={vi.fn()}/>);
  expect(screen.getByRole('region', {name: 'Overview filter results'})).toHaveTextContent('1 of 1 candidates');
});
