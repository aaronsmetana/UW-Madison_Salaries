/**
 * CPI-U (Consumer Price Index for All Urban Consumers, U.S. city average, all items, NSA, series CUUR0000SA0)
 * annual averages, used to express a past year's salary in today's purchasing power ("real dollars").
 *
 * 2021–2025 are BLS's published annual averages (data.bls.gov, read 2026-12-15). 2025's is BLS's own average of
 * eleven months: no prices were collected for October 2025, in the lapse in appropriations. 2026 is not a full year
 * yet, so it is the average of the months BLS has published, January–November (11 months, 333.067); the December
 * figure and the official annual average come out in mid-January 2027, and this line should be set to it then.
 * The 2026 figure used to be projected from May's 12-month rate (335.4), which overstated it by 0.7%.
 */
const CPI_U_ANNUAL: Record<number, number> = {
  2021: 270.97,
  2022: 292.655,
  2023: 304.702,
  2024: 313.689,
  2025: 321.943,
  2026: 333.067, // January–November average; set to BLS's annual average when published (see above)
};

const YEARS = Object.keys(CPI_U_ANNUAL).map(Number);
export const REAL_BASE_YEAR = Math.max(...YEARS);
const MIN_YEAR = Math.min(...YEARS);

/** Converts `amount` earned in `fromYear` to its equivalent purchasing power in REAL_BASE_YEAR dollars. */
export function toReal(amount: number, fromYear: number): number {
  const clamped = Math.min(REAL_BASE_YEAR, Math.max(MIN_YEAR, Math.round(fromYear)));
  return amount * (CPI_U_ANNUAL[REAL_BASE_YEAR] / CPI_U_ANNUAL[clamped]);
}
