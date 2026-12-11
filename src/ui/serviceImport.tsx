import type { DuplicateChoice } from '../core/importTable';
import { buildServiceImportRows, serviceTemplate, toServices, type ServiceImportRow } from '../core/serviceImport';
import type { Service, Vehicle } from '../data/model';
import { repo } from '../data/repo';
import { importOptionalNumber, importYesNo, ImportPage, type ImportColumn } from './importPage';

const config = {
  label: '保養紀錄',
  templateName: '保養',
  section: 'maintenance',
  destination: 'service',
  help: '請填日期、里程和項目。多個項目可用頓號、逗號、斜線或分號分隔。金額、店家、行前檢查及備註可留空。',
  duplicateKey: '同一天、同里程、同項目',
  template: serviceTemplate,
  load: (id: string) => repo.list('services', id),
  build: buildServiceImportRows,
  columns: [
    { label: '項目', required: true, cell: row => row.title || undefined },
    { label: '金額', cell: row => row.entered?.['金額'] === undefined ? undefined : importOptionalNumber(row.amount) },
    { label: '店家', cell: row => row.shop || undefined },
    { label: '行前檢查', cell: row => importYesNo(row.preTrip) },
    { label: '備註', cell: row => row.note || undefined },
  ] satisfies ImportColumn<ServiceImportRow>[],
  convert: (rows: ServiceImportRow[], existing: Service[], vehicle: Vehicle, duplicates: DuplicateChoice) => {
    const result = toServices(rows, { vehicle, existing, duplicates });
    return { ...result, bundle: { services: result.logs } };
  },
} as const;

export function ServiceImport() {
  return <ImportPage<Service, ServiceImportRow> config={config} />;
}
