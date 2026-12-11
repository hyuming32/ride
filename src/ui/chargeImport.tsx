import { Navigate } from 'react-router-dom';
import { buildChargeImportRows, chargeTemplate, toChargeLogs, type ChargeImportRow } from '../core/chargeImport';
import type { DuplicateChoice } from '../core/importTable';
import { chargeModes, type EnergyLog, type Vehicle } from '../data/model';
import { repo } from '../data/repo';
import { useRide } from './context';
import { importNumber, importOptionalNumber, ImportPage, type ImportColumn } from './importPage';

const config = {
  label: '充電紀錄',
  templateName: '充電',
  section: 'energy',
  destination: 'history',
  help: '只有日期必填。里程、度數、每度單價、金額可之後再補。填寫度數與每度單價可推算金額。時間可填 0830 或 8:30。',
  duplicateKey: '同日且里程相同，或同日皆缺里程且金額或度數相同',
  template: chargeTemplate,
  eligible: (vehicle: Vehicle) => vehicle.powertrain === 'ev' || vehicle.powertrain === 'phev',
  load: (id: string) => repo.list('energy_logs', id),
  build: buildChargeImportRows,
  columns: [
    { label: '度數', cell: row => importOptionalNumber(row.kwh, row.calculated.includes('kwh')) },
    { label: '每度單價', cell: row => importOptionalNumber(row.unitPrice, row.calculated.includes('unitPrice')) },
    { label: '金額', cell: row => importNumber(row.amount, row.calculated.includes('amount')) },
    { label: '充電方式', cell: row => row.chargeMode && chargeModes[row.chargeMode] },
    { label: '充電前電量（%）', heading: '充電前電量', cell: row => importOptionalNumber(row.socBefore) },
    { label: '充電後電量（%）', heading: '充電後電量', cell: row => importOptionalNumber(row.socAfter) },
    { label: '地點', cell: row => row.place },
    { label: '車上顯示電耗', cell: row => importOptionalNumber(row.dashEfficiency) },
    { label: '備註', cell: row => row.note },
  ] satisfies ImportColumn<ChargeImportRow>[],
  convert: (rows: ChargeImportRow[], existing: EnergyLog[], vehicle: Vehicle, duplicates: DuplicateChoice) => {
    const result = toChargeLogs(rows, { vehicle, existing, duplicates });
    return { ...result, bundle: { energy_logs: result.logs, photos: [], ocr_samples: [] } };
  },
} as const;

export function ChargeImport() {
  const { vehicle, root } = useRide();
  return config.eligible(vehicle) ? <ImportPage<EnergyLog, ChargeImportRow> config={config} /> :
    <Navigate replace to={root + '/energy'} />;
}
