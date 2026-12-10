import type { DuplicateChoice } from '../core/importTable';
import { buildServiceImportRows, serviceTemplate, toServices, type ServiceImportRow } from '../core/serviceImport';
import type { Service, Vehicle } from '../data/model';
import { repo } from '../data/repo';
import { importNumber, ImportPage } from './importPage';

const config = {
  label: '保養紀錄',
  templateName: '保養',
  section: 'maintenance',
  destination: 'service',
  help: '請填日期、里程和項目。多個項目可用頓號、逗號、斜線或分號分隔。金額、店家及備註可留空。',
  duplicateKey: '同一天、同里程、同項目',
  template: serviceTemplate,
  headings: ['項目', '金額', '店家', '備註'],
  load: (id: string) => repo.list('services', id),
  build: buildServiceImportRows,
  cells: (row: ServiceImportRow) => [
    row.title || '—', importNumber(row.amount || undefined), row.shop || '—', row.note || '—',
  ],
  convert: (rows: ServiceImportRow[], existing: Service[], vehicle: Vehicle, duplicates: DuplicateChoice) => {
    const result = toServices(rows, { vehicle, existing, duplicates });
    return { ...result, bundle: { services: result.logs } };
  },
} as const;

export function ServiceImport() {
  return <ImportPage<Service, ServiceImportRow> config={config} />;
}
