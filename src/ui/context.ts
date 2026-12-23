import { createContext, useContext } from 'react';
import type { Settings, Tables, Vehicle } from '../data/model';
import { automaticSwap } from '../core/energy';
import { afterMeterReset, mileageOrder } from '../core/mileage';

export type Dataset = { [K in keyof Tables]: Tables[K][] };
export interface RideContext {
  vehicle: Vehicle;
  settings: Settings;
  data: Dataset;
  root: string;
  odometer: number;
  saveSettings: (next: Settings) => Promise<void>;
}
export const Context = createContext<RideContext | null>(null);
export function useRide() {
  const ride = useContext(Context);
  if (!ride) throw new Error('找不到車輛');
  return ride;
}
export function mileageRecords(data: Dataset, vehicle: Vehicle) {
  const initial = { odometer: vehicle.meterResetKm ?? vehicle.odometer, at: vehicle.meterResetAt || vehicle.purchasedOn || vehicle.createdAt };
  const records = [initial, ...data.energy_logs.filter(row => !row.odometerMissing && !automaticSwap(row)), ...data.services, ...data.adv_checks, ...data.notes]
    .filter(row => afterMeterReset(row, vehicle));
  return mileageOrder(records);
}
