import { Navigate } from 'react-router-dom';
import { buildImportRows, fuelTemplate, importFuelGrade, toEnergyLogs, type FuelImportRow } from '../core/fuelImport';
import type { DuplicateChoice } from '../core/importTable';
import type { EnergyLog, Vehicle } from '../data/model';
import { repo } from '../data/repo';
import { useRide } from './context';
import { importNumber, importOptionalNumber, importYesNo, ImportPage, type ImportColumn } from './importPage';

const config = {
  label: '加油紀錄',
  templateName: '加油',
  section: 'energy',
  destination: 'history',
  help: '只有日期必填。里程、公升數、單價、金額缺了也能匯入，之後可以再補；缺里程或公升數的那筆不算油耗。三項填兩項會自動算出第三項。新紀錄的是否加滿留空會視為加滿。時間可填 0830 或 8:30。',
  duplicateKey: '同日且里程相同，或同日皆缺里程且金額或公升數相同',
  template: fuelTemplate,
  eligible: (vehicle: Vehicle) => vehicle.powertrain !== 'ev',
  load: (id: string) => repo.list('energy_logs', id),
  build: buildImportRows,
  columns: [
    { label: '公升數', cell: row => importNumber(row.liters, row.calculated === 'liters') },
    { label: '單價', cell: row => importNumber(row.unitPrice, row.calculated === 'unitPrice') },
    { label: '金額', cell: row => importNumber(row.amount, row.calculated === 'amount') },
    { label: '油品', cell: row => row.fuel === 'diesel' ? '柴油' : row.fuel },
    { label: '是否加滿', cell: row => importYesNo(row.full) },
    { label: '地點', cell: row => row.place },
    { label: '中油牌價', cell: row => importOptionalNumber(row.listPrice) },
    { label: '加油機金額', cell: row => importOptionalNumber(row.pumpAmount) },
    { label: '車上顯示油耗', cell: row => importOptionalNumber(row.dashEfficiency) },
    { label: '備註', cell: row => row.note },
  ] satisfies ImportColumn<FuelImportRow>[],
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
