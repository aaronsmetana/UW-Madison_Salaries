import { describe, it, expect } from 'vitest';
import { cpiAt, monthOf, priceChange, realChange, keptPace, CPI_LAST_MONTH } from './cpi';

describe('cpi', () => {
  it("reads a snapshot's month from its id or its date", () => {
    expect(monthOf('2021-11-post')).toBe('2021-11');
    expect(monthOf('2026-09-01')).toBe('2026-09');
    expect(monthOf('2026-03')).toBe('2026-03');
    expect(monthOf('nope')).toBeNull();
    expect(monthOf(null)).toBeNull();
  });
  it("gives a month's own index, as BLS publishes it", () => {
    expect(cpiAt('2021-11-pre')).toBe(277.948);
    expect(cpiAt('2026-09-01')).toBe(336.94);
  });
  it('has no index for a month BLS did not collect, before 2021, or not yet published', () => {
    expect(cpiAt('2025-10')).toBeNull();
    expect(cpiAt('2020-12')).toBeNull();
    expect(cpiAt('2099-01')).toBeNull();
    expect(priceChange('2025-10', '2026-09')).toBeNull();
  });
  it('sets the months of a step against each other, not two years against each other', () => {
    // Mar → Sep 2026: one calendar year, prices up 2.0% (an annual table said 0%).
    expect(priceChange('2026-03', '2026-09')!).toBeCloseTo(336.94 / 330.213 - 1, 10);
    expect(Math.round(priceChange('2026-03', '2026-09')! * 1000) / 10).toBe(2);
    // Nov 2021 → Sep 2026: up 21.2%.
    expect(Math.round(priceChange('2021-11-post', '2026-09')! * 1000) / 10).toBe(21.2);
    expect(priceChange('2024-09', '2024-09')).toBe(0);
  });
  it('takes the price change out of a pay change, and grows a pay with prices', () => {
    const p = priceChange('2026-03', '2026-09')!;
    expect(realChange(p, '2026-03', '2026-09')!).toBeCloseTo(0, 12);
    expect(realChange(0.02, '2026-03', '2026-09')!).toBeLessThan(0);
    expect(keptPace(100_000, '2021-11', '2026-09')!).toBeCloseTo(100_000 * (336.94 / 277.948), 6);
    expect(realChange(0.1, '2025-10', '2026-09')).toBeNull();
  });
  it('runs to a published month, every month from January 2021 but October 2025', () => {
    expect(CPI_LAST_MONTH >= '2026-09').toBe(true);
    for (let y = 2021; y <= Number(CPI_LAST_MONTH.slice(0, 4)); y++) {
      for (let m = 1; m <= 12; m++) {
        const id = `${y}-${String(m).padStart(2, '0')}`;
        if (id > CPI_LAST_MONTH) break;
        if (id === '2025-10') expect(cpiAt(id), id).toBeNull();
        else expect(cpiAt(id), id).toBeGreaterThan(250);
      }
    }
  });
});
