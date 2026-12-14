import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lastSafeCopy, rememberBackup, rememberLocalExport } from './drive';

function mockLocalStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => { store.set(key, value); },
    removeItem: (key: string) => { store.delete(key); },
    clear: () => { store.clear(); },
  };
}

describe('lastSafeCopy', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('localStorage', mockLocalStorage());
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('雲端備份與本機匯出都沒有時回傳 undefined', () => {
    expect(lastSafeCopy('v1')).toBeUndefined();
  });

  it('只有其中一種備份時回傳該時間', () => {
    vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
    rememberBackup('v1', 'folder-1');
    expect(lastSafeCopy('v1')).toBe('2026-12-01T10:00:00.000Z');

    vi.setSystemTime(new Date('2026-12-02T10:00:00.000Z'));
    rememberLocalExport('v2');
    expect(lastSafeCopy('v2')).toBe('2026-12-02T10:00:00.000Z');
  });

  it('同時有雲端備份與本機匯出時取較新的時間', () => {
    vi.setSystemTime(new Date('2026-12-01T10:00:00.000Z'));
    rememberBackup('v1', 'folder-1');

    vi.setSystemTime(new Date('2026-12-05T08:00:00.000Z'));
    rememberLocalExport('v1');
    expect(lastSafeCopy('v1')).toBe('2026-12-05T08:00:00.000Z');

    vi.setSystemTime(new Date('2026-12-10T12:00:00.000Z'));
    rememberBackup('v1', 'folder-2');
    expect(lastSafeCopy('v1')).toBe('2026-12-10T12:00:00.000Z');
  });
});
