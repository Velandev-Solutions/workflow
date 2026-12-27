import { describe, it, expect } from 'vitest';
import { parsePlan, parseReferenceUiUrls } from '../src/planner/schema';
import { isValidDateKey, matchesRecurrence, nextWorkDay } from '../src/utils/date';
import { makePlan, makeIssue } from './fixtures';

describe('date & recurrence helpers', () => {
  it('validates calendar date keys strictly', () => {
    expect(isValidDateKey('2026-12-20')).toBe(true);
    expect(isValidDateKey('2026-02-30')).toBe(false);
    expect(isValidDateKey('20-12-2026')).toBe(false);
  });

  it('skips weekends in nextWorkDay', () => {
    expect(nextWorkDay('2026-12-18')).toBe('2026-12-21'); // Fri → Mon
    expect(nextWorkDay('2026-12-19')).toBe('2026-12-21'); // Sat → Mon
    expect(nextWorkDay('2026-12-21')).toBe('2026-12-22'); // Mon → Tue
  });

  it('evaluates daily, weekdays, and weekly recurrence rules', () => {
    expect(matchesRecurrence('daily', '2026-12-19')).toBe(true); // Sat
    expect(matchesRecurrence('weekdays', '2026-12-19')).toBe(false);
    expect(matchesRecurrence('weekdays', '2026-12-21')).toBe(true); // Mon
    expect(matchesRecurrence('weekly:MON,WED,FRI', '2026-12-21')).toBe(true);
    expect(matchesRecurrence('weekly:MON,WED,FRI', '2026-12-22')).toBe(false);
  });
});

describe('extended planner brief & daily fields', () => {
  it('accepts optional estimatedHours and dayOffset on plan issues', () => {
    const plan = makePlan({
      issues: [
        makeIssue({ ref: 'T1', sprintRef: 'S1', estimatedHours: 4, dayOffset: 0 }),
        makeIssue({ ref: 'T2', sprintRef: 'S2', estimatedHours: 6, dayOffset: 1, dependsOn: ['T1'] }),
      ],
    });
    const parsed = parsePlan(plan);
    expect(parsed.ok).toBe(true);
  });

  it('sanitizes referenceUiUrls and drops non-http links', () => {
    const raw = JSON.stringify([
      { label: 'Figma', url: 'https://figma.com/file/123', notes: 'Main UI' },
      { label: 'Bad', url: 'javascript:alert(1)' },
      { label: 'MissingUrl' },
    ]);
    expect(parseReferenceUiUrls(raw)).toEqual([
      { label: 'Figma', url: 'https://figma.com/file/123', notes: 'Main UI' },
    ]);
  });
});
