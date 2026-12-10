import { describe, expect, it } from 'vitest';
import { reviveBundle } from './exchange';
import type { Bundle, Note, Vehicle } from './model';

const original = '2026-12-01T00:00:00.000+08:00';
const deletedAt = '2026-12-02T00:00:00.000+08:00';
const restoredAt = '2026-12-03T00:00:00.000+08:00';
const vehicle: Vehicle = {
  id: 'v', vehicleId: 'v', name: '測試車', plate: '', type: 'car', powertrain: 'gas', odometer: 0, specs: [],
  createdAt: original, updatedAt: original, deletedAt: null, syncState: 'synced',
};
const note: Note = {
  id: 'note', vehicleId: 'v', title: '測試筆記', at: original, odometer: 0, resolved: false,
  createdAt: original, updatedAt: original, deletedAt: null, syncState: 'synced',
};
const deletedNote = { ...note, id: 'deleted-note', deletedAt: original };
const photo = {
  id: 'photo', vehicleId: 'v', createdAt: original, updatedAt: original, deletedAt: null, syncState: 'synced' as const,
  path: 'photos/2026-12/photo.jpg', blob: new Blob(['photo']),
};
const bundle: Bundle = { vehicles: [vehicle], notes: [note, deletedNote], photos: [photo] };
const deletedVehicle = { ...vehicle, updatedAt: deletedAt, deletedAt };

describe('還原已刪除車輛的備份', () => {
  it('更新所有資料列的時間和同步狀態，保留各列的刪除時間', () => {
    const stamp = { updatedAt: restoredAt, syncState: 'dirty' };
    expect(reviveBundle(bundle, deletedVehicle, restoredAt)).toEqual({
      vehicles: [{ ...vehicle, ...stamp }],
      notes: [{ ...note, ...stamp }, { ...deletedNote, ...stamp }],
      photos: [{ ...photo, ...stamp }],
    });
    expect(bundle.vehicles?.[0]).toMatchObject({ updatedAt: original, syncState: 'synced' });
  });

  it('還原時間和刪除時間相同時，使用更新的時間', () => {
    expect(reviveBundle(bundle, deletedVehicle, deletedAt).vehicles?.[0].updatedAt)
      .toBe('2026-12-02T00:00:00.001+08:00');
  });

  it('本機車輛未刪除時保留備份原樣', () => {
    expect(reviveBundle(bundle, vehicle, restoredAt)).toBe(bundle);
  });

  it('本機沒有同一台車時保留備份原樣', () => {
    expect(reviveBundle(bundle, undefined, restoredAt)).toBe(bundle);
  });

  it('備份中的車輛已刪除時保留備份原樣', () => {
    const deletedBundle = { ...bundle, vehicles: [deletedVehicle] };
    expect(reviveBundle(deletedBundle, deletedVehicle, restoredAt)).toBe(deletedBundle);
  });
});
