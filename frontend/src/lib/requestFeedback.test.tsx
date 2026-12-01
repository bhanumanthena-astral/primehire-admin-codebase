import {render, screen, act} from '@testing-library/react';
import {it, expect, vi} from 'vitest';
import {Toaster} from '@/components/ui/toast';
import {withRequestFeedback} from './requestFeedback';

it('shows the saved assignment or an actionable failure and preserves the response', async () => {
  vi.stubGlobal('matchMedia', () => ({matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}}));
  Object.defineProperty(Element.prototype, 'animate', {configurable: true, value: () => ({cancel() {}, play() {}, pause() {}, finished: Promise.resolve()})});
  render(<Toaster/>);
  const send = vi.fn().mockResolvedValueOnce(new Response('{}')).mockResolvedValueOnce(new Response(null,{status:500}));
  const request = withRequestFeedback(send);
  const path = '/api/jobs/example/developer-assignment';
  await act(async () => {expect((await request(path,{method:'PUT'})).ok).toBe(true);});
  expect(await screen.findByText('Developer assignment saved')).toBeVisible();
  await act(async () => {expect((await request(path,{method:'PUT'})).status).toBe(500);});
  expect(await screen.findByText('Could not save developer assignment', {selector:'h2'})).toBeVisible();
  expect(screen.queryByText(/PUT \/api/)).toBeNull();
});
