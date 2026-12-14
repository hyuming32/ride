import { createContext, useContext } from 'react';
import type { Settings, Vehicle } from '../data/model';
import { mileageRecords, type Dataset } from '../core/energy';

export { mileageRecords, type Dataset };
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
