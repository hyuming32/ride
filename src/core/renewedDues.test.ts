import { describe, expect, it } from 'vitest';
import type { Due } from '../data/model';
import { withoutRenewed } from './dues';

type Policy = Pick<Due, 'kind' | 'dueOn' | 'startsOn' | 'paidOn' | 'estimated'>;
const due = (kind: Due['kind'], dueOn: string, extra: Partial<Policy> = {}): Policy => ({ kind, dueOn, ...extra });
const left = (...rows: Policy[]) => withoutRenewed(rows).map(row => row.kind + ' ' + row.dueOn);

describe('續保後不再追蹤舊保單', () => {
  it.each(['insurance', 'voluntary'] as const)('%s 只留最新一張', kind => {
    expect(left(due(kind, '2025-05-01', { paidOn: '2024-04-20' }), due(kind, '2027-05-01', { paidOn: '2026-04-20' }), due(kind, '2026-05-01')))
      .toEqual([kind + ' 2027-05-01']);
  });
  it('還沒續保的保單，到期前後都繼續提醒', () => {
    expect(left(due('insurance', '2026-05-01', { paidOn: '2025-04-20' }), due('voluntary', '2027-05-01')))
      .toEqual(['insurance 2026-05-01', 'voluntary 2027-05-01']);
  });
  it('同時投保、到期日不同的任意險分開追蹤', () => {
    const body = due('voluntary', '2027-03-01', { startsOn: '2026-03-01' });
    const liability = due('voluntary', '2027-09-01', { startsOn: '2026-09-01' });
    expect(left(body, liability)).toHaveLength(2);
    expect(left(body, liability, due('voluntary', '2028-03-01'))).toEqual(['voluntary 2027-09-01', 'voluntary 2028-03-01']);
  });
  it('未到期的預估不算續保，稅費與驗車不受影響', () => {
    expect(left(due('insurance', '2026-05-01'), due('insurance', '2027-05-01', { estimated: true }))).toHaveLength(2);
    expect(left(due('license', '2025-04-30'), due('license', '2026-04-30'), due('inspection', '2025-06-01'), due('inspection', '2026-06-01'))).toHaveLength(4);
  });
});
