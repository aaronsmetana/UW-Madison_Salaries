import { fmtSnapTick } from './chartStyle';
import { reportingChange } from './queries';

/**
 * Snapshots on a true date axis.
 *
 * Every chart over time used to space snapshots evenly, one category each. The gaps between them run
 * from zero (the pre- and post-TTC pair share a date) to fourteen months (Aug 2022 → Oct 2023), so
 * an even spacing gave a same-day relabel as much width as a year and a quarter, and bent every slope
 * drawn across it. Here x is the snapshot's own date.
 */

const DAY = 864e5;

/** How far either side of their shared date the pre- and post-TTC twins sit. They are one date in the
 *  source; drawn on it they would stack into one point, and the reclassification between them is the
 *  thing a reader needs to see. 15 days is a sliver on a four-year axis (~1% of its width). */
export const TTC_OFFSET_DAYS = 15;

const dayOf = (date: string): number => Date.parse(`${String(date).slice(0, 10)}T00:00:00Z`);

/** -1 for the pre-TTC twin, +1 for post-TTC, 0 for any other snapshot. */
function ttcSide(idOrLabel: string): number {
  const s = idOrLabel.toLowerCase();
  if (s.endsWith('-pre') || s.includes('pre-ttc')) return -1;
  if (s.endsWith('-post') || s.includes('post-ttc')) return 1;
  return 0;
}

/** A snapshot's position on the date axis, in epoch ms. Accepts a snapshot id or label. */
export function snapX(date: string, idOrLabel: string): number {
  return dayOf(date) + ttcSide(idOrLabel) * TTC_OFFSET_DAYS * DAY;
}

/** Any row that names its snapshot by date and label (pivoted chart rows type them loosely). */
export type SnapRow = { date?: unknown; label?: unknown; x?: unknown };

/** `rows`, each with its `x` on the date axis from its own date and label. */
export function withSnapX<T extends SnapRow>(rows: readonly T[]): (T & { x: number })[] {
  return rows.map((r) => ({ ...r, x: snapX(String(r.date ?? ''), String(r.label ?? '')) }));
}

export interface SnapTick {
  x: number;
  label: string;
}

/**
 * One tick per snapshot DATE. The TTC twins share one tick, "Nov '21", at their common date: two
 * ticks 30 days apart sit ~17px apart on a laptop-width axis and print on top of each other.
 */
export function snapTicks(rows: readonly SnapRow[]): SnapTick[] {
  const byDate = new Map<number, string>();
  for (const r of rows) {
    const x = dayOf(String(r.date));
    if (!byDate.has(x)) byDate.set(x, fmtSnapTick(String(r.label)).replace(/·(pre|post)$/i, ''));
  }
  return [...byDate.entries()].sort((a, b) => a[0] - b[0]).map(([x, label]) => ({ x, label }));
}

/** One tick a year, at its first snapshot, named by the year ("2022"). */
export function yearTicks(rows: readonly SnapRow[]): SnapTick[] {
  const byYear = new Map<string, number>();
  for (const r of rows) {
    const y = String(r.date).slice(0, 4), x = dayOf(String(r.date));
    if (!byYear.has(y) || x < byYear.get(y)!) byYear.set(y, x);
  }
  return [...byYear.entries()].sort((a, b) => a[1] - b[1]).map(([y, x]) => ({ x, label: y }));
}

/**
 * Props for a Recharts `<XAxis>` on the date axis. Rows must carry `x` from `snapX` under `dataKey`.
 * `interval="preserveStartEnd"` with `minTickGap` lets Recharts drop the ticks whose measured labels
 * would collide at the chart's real width, keeping the first and last.
 */
export function snapAxisProps(rows: readonly SnapRow[], dataKey = 'x', opts: { years?: boolean } = {}) {
  // A narrow chart (the raise case's, in its document's column, RC6): a tick at each year's first snapshot,
  // named by its year, every one of them shown — at a snapshot a tick, Recharts dropped whichever collided, and
  // Sep '24 and Sep '25 went unnamed between their neighbours.
  const ticks = opts.years ? yearTicks(rows) : snapTicks(rows);
  const xs = rows.map((r) => snapX(String(r.date), String(r.label)));
  const lo = xs.length ? Math.min(...xs) : 0;
  const hi = xs.length ? Math.max(...xs) : 1;
  const labelAt = (v: number) => ticks.find((t) => Math.abs(t.x - v) < DAY)?.label ?? '';
  return {
    type: 'number' as const,
    dataKey,
    scale: 'time' as const,
    domain: [lo, hi] as [number, number],
    ticks: ticks.map((t) => t.x),
    tickFormatter: labelAt,
    interval: opts.years ? 0 : ('preserveStartEnd' as const),
    minTickGap: 14,
    padding: { left: 16, right: 16 },
  };
}

/**
 * The breaks in this data that are not changes in pay or staff: the reclassification, and the Sep 2025 change in
 * how 9-month pay is reported. One list, so every chart marks the same dates the same way.
 *
 * Oct 2023 was a third, "the report that stopped covering students and trainees", and it never was: that report
 * lists no unpaid $0 appointments (Aug 2022 had 7,277, mostly affiliates coded OT1–OT6), which no count here ever
 * included. Paid people rose 7.5% into it, every employee category held or grew (Employees in Training 636 → 694),
 * and paid leavers ran 1.2% a month across its 14-month step, inside the 1.2–2.1% of every other step. So nothing
 * about paid headcount, joiners or leavers breaks there, and no chart marks it.
 */
export const KNOWN_BREAKS = [
  { id: 'ttc', snapshotId: '2021-11-post', date: '2021-11-01', label: 'TTC reclassification', short: 'TTC', kind: 'relabel' },
  { id: 'nineMonth2025', snapshotId: '2025-09', date: '2025-09-01', label: '9-month pay reported differently', short: '9-month reporting', kind: 'reporting' },
] as const;

export type KnownBreak = (typeof KNOWN_BREAKS)[number];

export function knownBreak(id: KnownBreak['id']): KnownBreak {
  return KNOWN_BREAKS.find((b) => b.id === id)!;
}

/**
 * Indices where a pay series must break rather than draw a line: the point at `i` is on a different
 * reporting footing from the one at `i - 1` (today, only the 9-month change). Drawn joined, the ×11/9
 * step reads as a 26% raise.
 */
export function reportingBreaks(rows: readonly { basis: string | null | undefined }[]): number[] {
  const out: number[] = [];
  for (let i = 1; i < rows.length; i++) if (reportingChange(rows[i - 1].basis, rows[i].basis)) out.push(i);
  return out;
}
