/**
 * Prices: the Consumer Price Index for All Urban Consumers (CPI-U), U.S. city average, all items, not seasonally
 * adjusted (BLS series CUUR0000SA0), month by month. Read from BLS's public API on 2026-12-15.
 *
 * Every pay change the site states between two snapshots is set beside the change in prices over the same months:
 * each snapshot's month against the other's. It used annual averages, so every month of a year counted as one
 * price level: a Mar 2026 → Sep 2026 step showed prices flat when they rose 2.0%.
 *
 * October 2025 has no index: BLS collected no prices that month, in the lapse in appropriations. No snapshot falls
 * in it; a month with no index gives no price change rather than a guessed one.
 *
 * A release whose snapshot month is past the last month here shows no price change for it until the month is
 * added (BLS publishes a month's index in the middle of the month after).
 */
const CPI_U: Record<string, number> = {
  '2021-01': 261.582, '2021-02': 263.014, '2021-03': 264.877, '2021-04': 267.054, '2021-05': 269.195, '2021-06': 271.696,
  '2021-07': 273.003, '2021-08': 273.567, '2021-09': 274.310, '2021-10': 276.589, '2021-11': 277.948, '2021-12': 278.802,
  '2022-01': 281.148, '2022-02': 283.716, '2022-03': 287.504, '2022-04': 289.109, '2022-05': 292.296, '2022-06': 296.311,
  '2022-07': 296.276, '2022-08': 296.171, '2022-09': 296.808, '2022-10': 298.012, '2022-11': 297.711, '2022-12': 296.797,
  '2023-01': 299.170, '2023-02': 300.840, '2023-03': 301.836, '2023-04': 303.363, '2023-05': 304.127, '2023-06': 305.109,
  '2023-07': 305.691, '2023-08': 307.026, '2023-09': 307.789, '2023-10': 307.671, '2023-11': 307.051, '2023-12': 306.746,
  '2024-01': 308.417, '2024-02': 310.326, '2024-03': 312.332, '2024-04': 313.548, '2024-05': 314.069, '2024-06': 314.175,
  '2024-07': 314.540, '2024-08': 314.796, '2024-09': 315.301, '2024-10': 315.664, '2024-11': 315.493, '2024-12': 315.605,
  '2025-01': 317.671, '2025-02': 319.082, '2025-03': 319.799, '2025-04': 320.795, '2025-05': 321.465, '2025-06': 322.561,
  '2025-07': 323.048, '2025-08': 323.976, '2025-09': 324.800, /* 2025-10: not collected */ '2025-11': 324.122, '2025-12': 324.054,
  '2026-01': 325.252, '2026-02': 326.785, '2026-03': 330.213, '2026-04': 333.020, '2026-05': 335.123, '2026-06': 333.952,
  '2026-07': 333.918, '2026-08': 334.980, '2026-09': 336.940, '2026-10': 337.511, '2026-11': 336.040,
};

/** The first and last months with an index. */
export const CPI_FIRST_MONTH = Object.keys(CPI_U).sort()[0];
export const CPI_LAST_MONTH = Object.keys(CPI_U).sort().at(-1)!;

/** The month a snapshot stands for, "YYYY-MM", from its id ("2021-11-post") or its date ("2026-09-01"). */
export function monthOf(idOrDate: string | null | undefined): string | null {
  const m = /^(\d{4})-(\d{2})/.exec(String(idOrDate ?? ''));
  return m ? `${m[1]}-${m[2]}` : null;
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** A snapshot's month as a prices sentence names it, "Nov 2021": the month the index is read at, without a TTC twin's
 *  "(Pre-TTC)", which says nothing about prices. */
export function monthLabel(idOrDate: string | null | undefined): string {
  const m = monthOf(idOrDate);
  return m ? `${MON[Number(m.slice(5)) - 1]} ${m.slice(0, 4)}` : '';
}

/** The index for a snapshot's month, or null where there is none (before 2021, October 2025, not yet published). */
export function cpiAt(idOrDate: string | null | undefined): number | null {
  const m = monthOf(idOrDate);
  return m != null && CPI_U[m] != null ? CPI_U[m] : null;
}

/** How much prices changed from one snapshot's month to another's (0.02 = up 2%), or null without both indexes. */
export function priceChange(from: string | null | undefined, to: string | null | undefined): number | null {
  const a = cpiAt(from), b = cpiAt(to);
  return a != null && b != null ? b / a - 1 : null;
}

/** A pay change with the change in prices over the same months taken out (its real change), or null. */
export function realChange(nominal: number, from: string | null | undefined, to: string | null | undefined): number | null {
  const p = priceChange(from, to);
  return p == null ? null : (1 + nominal) / (1 + p) - 1;
}

/** What `amount` paid in `from`'s month would have to be in `to`'s month to buy the same: the pay that kept pace. */
export function keptPace(amount: number, from: string | null | undefined, to: string | null | undefined): number | null {
  const p = priceChange(from, to);
  return p == null ? null : amount * (1 + p);
}
