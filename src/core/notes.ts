import type { Note, NoteEntry } from '../data/model';
import { chronological } from './energy';
import { recordTime } from './time';

const dateTime = (at: string) => at.slice(0, 16).replace('T', ' ');

/** 同一天只顯示一次日期，例如 2026-12-23 10:30–12:30。 */
export function showPeriod(at: string, endAt?: string): string {
  if (!endAt) return dateTime(at);
  return dateTime(at) + (at.slice(0, 10) === endAt.slice(0, 10) ? '–' + endAt.slice(11, 16) : ' – ' + dateTime(endAt));
}

/**
 * 保養報告要列出的車況主題，只含勾選的紀錄，最近的主題在前。
 * 指定年度時列出該年紀錄；否則列出處理中的主題，加上最近一個主題。
 */
export function reportTopics(notes: readonly Note[], entries: readonly NoteEntry[], year?: string) {
  const topics = notes.filter(note => !note.deletedAt).flatMap(note => {
    const picked = chronological(entries.filter(entry => entry.noteId === note.id && !entry.deletedAt && entry.inReport &&
      (!year || entry.at.startsWith(year))));
    return picked.length ? [{ note, entries: picked }] : [];
  }).sort((a, b) => recordTime(b.entries.at(-1)!.at) - recordTime(a.entries.at(-1)!.at));
  return year ? topics : topics.filter((topic, index) => index === 0 || !topic.note.resolved);
}
