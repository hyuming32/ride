import Dexie, { type Table } from 'dexie';
import { mergeRows } from '../core/merge';
import { taipei, uuid7 } from '../core/time';
import { defaultColors, type Bundle, type EnergyLog, type Row, type Settings, type TableName, type Tables } from './model';

export const tableNames = [
  'vehicles', 'energy_logs', 'services', 'adv_checks', 'adv_items', 'notes',
  'note_entries', 'dues', 'expenses', 'ocr_samples', 'settings', 'photos', 'reminders',
] as const satisfies readonly TableName[];

export interface Repository {
  list<K extends TableName>(table: K, vehicleId?: string, includeDeleted?: boolean): Promise<Tables[K][]>;
  save(bundle: Bundle): Promise<void>;
  merge(bundle: Bundle): Promise<void>;
  remove(table: TableName, id: string): Promise<void>;
  removeVehicle(vehicleId: string): Promise<void>;
  clearLearning(vehicleId: string): Promise<void>;
  postMonthlySwap(row: EnergyLog): Promise<void>;
  subscribe(listener: () => void): () => void;
}

class DexieRepository implements Repository {
  private readonly db = new Dexie('ride');
  private readonly listeners = new Set<() => void>();
  private readonly channel = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('ride-changes');

  constructor() {
    this.db.version(1).stores(Object.fromEntries(tableNames.filter(name => name !== 'reminders').map(name => [name, 'id, vehicleId'])));
    this.db.version(2).stores({ reminders: 'id, vehicleId' });
    this.channel?.addEventListener('message', () => this.notify(false));
  }

  private table<K extends TableName>(name: K): Table<Tables[K], string> {
    return this.db.table(name);
  }

  async list<K extends TableName>(name: K, vehicleId?: string, includeDeleted = false): Promise<Tables[K][]> {
    const table = this.table(name);
    const records = await (vehicleId ? table.where('vehicleId').equals(vehicleId).toArray() : table.toArray());
    return includeDeleted ? records : records.filter(row => !row.deletedAt);
  }

  private notify(broadcast = true) {
    this.listeners.forEach(listener => listener());
    if (broadcast) this.channel?.postMessage('changed');
  }

  subscribe(listener: () => void) {
    this.listeners.add(listener);
    return () => { this.listeners.delete(listener); };
  }

  private async write(bundle: Bundle, merge: boolean) {
    const names = tableNames.filter(name => bundle[name]?.length);
    if (!names.length) return;
    if (bundle.ocr_samples?.length && !names.includes('photos')) names.push('photos');
    await this.db.transaction('rw', names.map(name => this.table(name)), async () => {
      for (const name of names) {
        const table = this.table(name);
        const incoming = bundle[name] ?? [];
        const existing = merge ? await table.bulkGet(incoming.map(row => row.id)) : [];
        await table.bulkPut(merge ? mergeRows(existing.filter(row => row !== undefined), incoming) : incoming);
      }
      if (bundle.ocr_samples?.length) {
        const affected = new Set(bundle.ocr_samples.map(row => row.vehicleId));
        for (const vehicleId of affected) await this.pruneLearning(vehicleId);
      }
    });
    this.notify();
  }

  save(bundle: Bundle) { return this.write(bundle, false); }
  merge(bundle: Bundle) { return this.write(bundle, true); }

  async remove(name: TableName, id: string) {
    const at = taipei();
    await this.table(name).update(id, { deletedAt: at, updatedAt: at, syncState: 'dirty' });
    this.notify();
  }

  async removeVehicle(vehicleId: string): Promise<void> {
    await this.db.transaction('rw', tableNames.map(name => this.table(name)), async () => {
      const at = taipei();
      const deleted = { deletedAt: at, updatedAt: at, syncState: 'dirty' as const };
      const activeRows = <K extends TableName>(name: K) =>
        this.table(name).where('vehicleId').equals(vehicleId).and(row => !row.deletedAt);
      for (const name of tableNames) {
        if (name === 'photos') await activeRows(name).modify({ ...deleted, blob: new Blob() });
        else if (name === 'ocr_samples') {
          await activeRows(name).modify({ ...deleted, blocks: [], parsed: {}, corrected: {}, photoPath: '' });
        } else await activeRows(name).modify(deleted);
      }
    });
    this.notify();
  }

  async postMonthlySwap(row: EnergyLog) {
    const energy = this.table('energy_logs');
    const inserted = await this.db.transaction('rw', energy, async () => {
      const month = row.at.slice(0, 7);
      const existing = await energy.where('vehicleId').equals(row.vehicleId)
        .and(log => log.chargeMode === 'swap' && log.at.startsWith(month)).first();
      if (existing) return false;
      await energy.add(row);
      return true;
    });
    if (inserted) this.notify();
  }

  private async pruneLearning(vehicleId: string) {
    const samples = this.table('ocr_samples');
    const photos = this.table('photos');
    const records = await samples.where('vehicleId').equals(vehicleId).and(row => !row.deletedAt).sortBy('createdAt');
    const expired = records.slice(0, Math.max(0, records.length - 300));
    const paths = new Set(expired.map(row => row.photoPath).filter(path => path.startsWith('learning/')));
    const pictures = await photos.where('vehicleId').equals(vehicleId).and(row => paths.has(row.path)).toArray();
    await samples.bulkPut(expired.map(row => {
      const changed = touch(row);
      return { ...changed, blocks: [], parsed: {}, corrected: {}, photoPath: '', deletedAt: changed.updatedAt };
    }));
    await photos.bulkPut(pictures.map(row => {
      const changed = touch(row);
      return { ...changed, blob: new Blob(), deletedAt: changed.updatedAt };
    }));
  }

  async clearLearning(vehicleId: string) {
    const samples = this.table('ocr_samples');
    await this.db.transaction('rw', samples, this.table('photos'), async () => {
      const rows = await samples.where('vehicleId').equals(vehicleId).toArray();
      const at = taipei();
      await samples.bulkPut(rows.map(row => ({
        ...row, blocks: [], parsed: {}, corrected: {}, photoPath: '', updatedAt: at, deletedAt: at, syncState: 'dirty',
      })));
      const photos = this.table('photos');
      const learning = await photos.where('vehicleId').equals(vehicleId)
        .and(row => row.path.startsWith('learning/') && !row.deletedAt).toArray();
      await photos.bulkPut(learning.map(row => ({
        ...row, blob: new Blob(), updatedAt: at, deletedAt: at, syncState: 'dirty',
      })));
    });
    this.notify();
  }
}

export const repo: Repository = new DexieRepository();

function deviceId() {
  const existing = localStorage.getItem('ride-device');
  if (existing) return existing;
  const id = uuid7();
  localStorage.setItem('ride-device', id);
  return id;
}

export function newRow(vehicleId?: string, id?: string, now?: Date): Row {
  id ??= uuid7(now?.getTime());
  const at = taipei(now);
  return { id, vehicleId: vehicleId ?? id, createdAt: at, updatedAt: at, deletedAt: null, deviceId: deviceId(), syncState: 'dirty' };
}

export function touch<T extends Row>(row: T, now = new Date()): T {
  const at = taipei(new Date(Math.max(now.getTime(), Date.parse(row.updatedAt) + 1)));
  return { ...row, updatedAt: at, deviceId: deviceId(), syncState: 'dirty' };
}

export function defaultSettings(vehicleId: string): Settings {
  return {
    ...newRow(vehicleId), advanced: false, colors: { ...defaultColors }, palette: [],
    include: { monthlyParking: true, loanInterest: true, parking: true, etc: true, fine: true, other: true },
    learning: false, reminders: true, reminderDays: [30, 7, 0],
  };
}
