import { describe, expect, it } from 'vitest';
import type { Note, NoteEntry } from '../data/model';
import { reportTopics, showPeriod } from './notes';

describe('showPeriod', () => {
  it('同一天只寫一次日期，跨日寫完整時間', () => {
    expect(showPeriod('2026-12-21T13:00:00.000+08:00')).toBe('2026-12-21 13:00');
    expect(showPeriod('2026-12-23T10:30:00.000+08:00', '2026-12-23T12:30:00.000+08:00')).toBe('2026-12-23 10:30–12:30');
    expect(showPeriod('2026-12-23T23:30', '2026-12-24T00:30')).toBe('2026-12-23 23:30 – 2026-12-24 00:30');
  });
});

describe('reportTopics', () => {
  const note = (id: string, resolved = false) => ({ id, resolved, deletedAt: null }) as Note;
  const entry = (id: string, noteId: string, at: string, inReport = true) => ({ id, noteId, at, inReport, deletedAt: null }) as NoteEntry;
  const notes = [note('old', true), note('open'), note('new', true), note('none')];
  const entries = [
    entry('1', 'old', '2025-03-01T08:00'), entry('2', 'open', '2026-02-01T08:00'), entry('3', 'open', '2025-12-31T08:00'),
    entry('4', 'open', '2026-02-02T08:00', false), entry('5', 'new', '2026-12-01T08:00'), entry('6', 'none', '2026-12-02T08:00', false),
  ];
  const ids = (year?: string) => reportTopics(notes, entries, year).map(topic => [topic.note.id, topic.entries.map(row => row.id)]);
  it('列出處理中的主題和最近一個主題，只含勾選的紀錄', () => {
    expect(ids()).toEqual([['new', ['5']], ['open', ['3', '2']]]);
  });
  it('指定年度時只列該年紀錄', () => {
    expect(ids('2025')).toEqual([['open', ['3']], ['old', ['1']]]);
  });
});
