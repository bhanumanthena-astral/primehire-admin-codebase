import { describe, it, expect } from 'vitest';
import { jobLocalInput, jobUtcInput, setJobTimezone, jobDateBoundary, jobDate } from './jobTimezone';
import { istDate, istDateTime, istInput, istToIso } from './istTime';
describe('organization date inputs', () => {
  it('uses IST independently of browser timezone and round trips', () => {
    setJobTimezone('Asia/Kolkata');
    expect(jobLocalInput('2026-10-13T09:00:00Z')).toBe('2026-10-13T14:30');
    expect(jobUtcInput('2026-10-13T14:30')).toBe('2026-10-13T09:00:00.000Z');
  });
  it('filters the whole organization-local date', () => {
    setJobTimezone('Asia/Kolkata');
    expect(jobDateBoundary('2026-10-13')).toBe('2026-10-12T18:30:00.000Z');
    expect(jobDateBoundary('2026-10-13',true)).toBe('2026-10-13T18:29:59.999Z');
  });
});
describe('IST everywhere', () => {
  it('treats the seeded UTC company setting as IST and says so', () => {
    setJobTimezone('UTC');
    expect(jobUtcInput('2026-12-14T18:40')).toBe('2026-12-14T13:10:00.000Z');
    expect(jobDate('2026-12-14T13:10:00Z')).toMatch(/6:40 pm IST/i);
    setJobTimezone('Asia/Kolkata');
  });
  it('shows and reads times in IST, including zone-less server times', () => {
    for (const value of ['2026-12-14T13:10:00Z', '2026-12-14T13:10:00']) {
      expect(istDateTime(value)).toMatch(/14 Dec 2026.*6:40 pm IST/i);
      expect(istInput(value)).toBe('2026-12-14T18:40');
    }
    expect(istDate('2026-12-14T20:00:00Z')).toMatch(/15 Dec 2026/);
    expect(istToIso('2026-12-14T18:40')).toBe('2026-12-14T13:10:00.000Z');
    expect(istToIso('2026-12-14')).toBe('2026-12-13T18:30:00.000Z');
    expect(istToIso('2026-12-14T13:10:00Z')).toBe('2026-12-14T13:10:00.000Z');
    expect(istDateTime('')).toBe('—');
  });
});
