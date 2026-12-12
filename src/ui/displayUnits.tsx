import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';
import { displayFormats, taiwanUnits, type DisplayUnits } from '../core/displayUnits';
import { useLocale } from './locale';

const key = 'ridewell.displayUnits';
const defaultContext = { ...displayFormats(taiwanUnits, 'zh-TW'), save: (_units: DisplayUnits): void => { throw new Error('DisplayUnitsProvider missing'); } };
const UnitContext = createContext(defaultContext);

function loadUnits(): DisplayUnits {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (saved && ['km', 'mi'].includes(saved.distance) && ['L', 'US gal'].includes(saved.volume) &&
        /^[A-Z]{3}$/.test(saved.currency) && Number.isFinite(saved.rate) && saved.rate > 0) {
      return { ...taiwanUnits, ...saved,
        economy: ['km/L', 'L/100km', 'mpg (US)'].includes(saved.economy) ? saved.economy : saved.distance === 'mi' && saved.volume === 'US gal' ? 'mpg (US)' : 'km/L',
        pressure: ['kPa', 'psi', 'bar'].includes(saved.pressure) ? saved.pressure : 'psi',
        region: ['TW', 'US', 'JP', 'EU'].includes(saved.region) ? saved.region : 'TW',
        rate: saved.currency === 'TWD' ? 1 : saved.rate };
    }
  } catch { /* Use defaults if storage is unavailable. */ }
  return taiwanUnits;
}

export function DisplayUnitsProvider({ children }: { children: ReactNode }) {
  const { language } = useLocale();
  const [units, setUnits] = useState(loadUnits);
  const context = useMemo(() => ({
    ...displayFormats(units, language),
    save(next: DisplayUnits) {
      localStorage.setItem(key, JSON.stringify(next));
      setUnits(next);
    },
  }), [units, language]);
  return <UnitContext.Provider value={context}>{children}</UnitContext.Provider>;
}

export function useDisplayUnits() {
  return useContext(UnitContext);
}
