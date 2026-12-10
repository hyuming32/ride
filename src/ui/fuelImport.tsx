import { Navigate } from 'react-router-dom';
import { buildImportRows, fuelTemplate, importFuelGrade, toEnergyLogs, type FuelImportRow } from '../core/fuelImport';
import type { DuplicateChoice } from '../core/importTable';
import type { EnergyLog, Vehicle } from '../data/model';
import { repo } from '../data/repo';
import { useRide } from './context';
import { importNumber, ImportPage } from './importPage';

const config = {
  label: '加油紀錄',
  templateName: '加油',
  section: 'energy',
  destination: 'history',
  help: '公升數、單價、金額填兩個即可。是否加滿留空會視為加滿。',
  duplicateKey: '同一天、同里程',
  template: fuelTemplate,
  headings: ['公升', '單價', '金額', '加滿'],
  eligible: (vehicle: Vehicle) => vehicle.powertrain !== 'ev',
  load: (id: string) => repo.list('energy_logs', id),
  build: buildImportRows,
  cells: (row: FuelImportRow) => [
    importNumber(row.liters, row.calculated === 'liters'),
    importNumber(row.unitPrice, row.calculated === 'unitPrice'),
    importNumber(row.amount, row.calculated === 'amount'),
    row.full === undefined ? '—' : row.full ? '是' : '否',
  ],
  convert: (rows: FuelImportRow[], existing: EnergyLog[], vehicle: Vehicle, duplicates: DuplicateChoice) => {
    const result = toEnergyLogs(rows, { vehicle, existing, fuel: importFuelGrade(existing, vehicle), duplicates });
    return { ...result, bundle: { energy_logs: result.logs, photos: [], ocr_samples: [] } };
  },
} as const;

export function FuelImport() {
  const { vehicle, root } = useRide();
  return vehicle.powertrain === 'ev' ? <Navigate replace to={root + '/energy'} /> :
    <ImportPage<EnergyLog, FuelImportRow> config={config} />;
}
