import { describe, expect, it } from 'vitest';
import type { EnergyLog, Row, Service, Vehicle } from '../data/model';
import { mileageRecords, type Dataset } from '../ui/context';
import { distance } from './energy';
import { afterMeterReset, mileageOrder } from './mileage';

const row: Row = {
  id: 'row', vehicleId: 'car', createdAt: '2026-01-01T00:00:00+08:00',
  updatedAt: '2026-01-01T00:00:00+08:00', deletedAt: null,
};
const vehicle: Vehicle = { ...row, id: 'car', type: 'car', powertrain: 'gas', name: '', plate: '', odometer: 10000, specs: [] };
const fuel = (at: string, odometer: number): EnergyLog =>
  ({ ...row, at: at + ':00.000+08:00', odometer, kind: 'fuel', place: '', note: '', amount: 0 });
const service = (at: string, odometer: number): Service => ({ ...row, at, odometer, title: '機油', amount: 0, shop: '', note: '' });
const current = (energy_logs: EnergyLog[], services: Service[], car = vehicle) =>
  mileageRecords({ energy_logs, services, adv_checks: [], notes: [] } as unknown as Dataset, car).at(-1)?.odometer;

describe('同一天的加油與保養', () => {
  it('先加油再保養，目前里程是保養的里程', () => {
    expect(current([fuel('2026-12-23T08:00', 10400)], [service('2026-12-23', 10500)])).toBe(10500);
  });
  it('先保養再加油，目前里程是加油的里程', () => {
    expect(current([fuel('2026-12-23T18:00', 10600)], [service('2026-12-23', 10500)])).toBe(10600);
  });
  it('前一天保養、隔天凌晨加油，不同天仍照日期', () => {
    expect(current([fuel('2026-12-24T00:30', 10400)], [service('2026-12-23', 10500)])).toBe(10400);
  });
  it('保養夾在兩次加油之間，依里程排入', () => {
    const rows = [service('2026-12-23', 10500), service('2026-12-23', 10300), fuel('2026-12-23T18:00', 10600), fuel('2026-12-23T08:00', 10400)];
    expect(mileageOrder(rows).map(item => item.odometer)).toEqual([10300, 10400, 10500, 10600]);
  });
});

describe('同一天加油與保養的里程統計', () => {
  const total = (energy_logs: EnergyLog[], services: Service[], car = vehicle) =>
    distance(mileageRecords({ energy_logs, services, adv_checks: [], notes: [] } as unknown as Dataset, car));
  it('先加油再保養，隔天再加油，不會多算當天的差距', () => {
    expect(total([fuel('2026-12-23T08:00', 10400), fuel('2026-12-24T08:00', 10600)], [service('2026-12-23', 10500)])).toBe(600);
  });
  it('先保養再加油，或保養夾在兩次加油之間，總里程相同', () => {
    expect(total([fuel('2026-12-23T18:00', 10600)], [service('2026-12-23', 10500)])).toBe(600);
    expect(total([fuel('2026-12-23T08:00', 10400), fuel('2026-12-23T18:00', 10600)], [service('2026-12-23', 10500)])).toBe(600);
  });
  it('換儀表當天的保養只算新儀表的里程', () => {
    const reset: Vehicle = { ...vehicle, meterResetAt: '2026-12-23T09:00:00.000+08:00', meterResetKm: 0 };
    expect(total([fuel('2026-12-23T12:00', 20), fuel('2026-12-24T08:00', 100)], [service('2026-12-23', 30)], reset)).toBe(100);
  });
});

describe('更換儀表當天的保養', () => {
  const reset: Vehicle = { ...vehicle, meterResetAt: '2026-12-23T09:00:00.000+08:00', meterResetKm: 0 };
  it('新儀表的保養里程會計入', () => {
    expect(current([], [service('2026-12-23', 30)], reset)).toBe(30);
  });
  it('舊儀表的保養里程不會變成目前里程', () => {
    expect(current([fuel('2026-12-23T08:00', 150000)], [service('2026-12-23', 150000)], reset)).toBe(0);
    expect(afterMeterReset(service('2026-12-22', 10), reset)).toBe(false);
    expect(afterMeterReset(service('2026-12-24', 5000), reset)).toBe(true);
  });
});
