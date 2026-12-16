/**
 * CPI-U (BLS series CUUR0000SA0) for the snapshots' months: a twin of src/lib/cpi's table, stated here so the specs
 * check the app against BLS's figures rather than against its own. A release whose month is missing fails
 * prices.spec's first test: add the month to lib/cpi and here.
 */
export const CPI: Record<string, number> = {
  '2021-11': 277.948, '2022-03': 287.504, '2022-08': 296.171, '2023-10': 307.671, '2024-04': 313.548,
  '2024-09': 315.301, '2025-04': 320.795, '2025-09': 324.8, '2026-03': 330.213, '2026-09': 336.94,
};
/** How much prices changed from one snapshot's month ("2021-11-01", "2021-11-post") to another's. */
export const prices = (from: string, to: string) => CPI[to.slice(0, 7)] / CPI[from.slice(0, 7)] - 1;
