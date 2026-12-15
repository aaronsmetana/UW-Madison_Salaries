import { useQuery } from '@tanstack/react-query';
import { query, queryColumns, getDB } from './duckdb';
import { buildTimeline, timelineKeysSql, timelineSql } from './timeline';
import { fetchData, type DepartmentChanges, type HomeStats, type Manifest, type RaiseSteps, type Reorganization, type SearchIndex, type Summary } from './manifest';
import { useControls } from '../state/controls';
import type { GradeBand } from './bands';
import { isNewRelease } from './release';

/**
 * Resolves once DuckDB-WASM + the Parquet have loaded; errors if the dataset can't be loaded.
 *
 * `enabled` is the whole point of this hook's shape. Booting DuckDB costs ~13.8 MB over the wire
 * (7.5 MB wasm + 6.0 MB Parquet + ~250 KB of worker/JS), so only a caller that actually intends to
 * query may start it. `useSql` passes its own `enabled` straight through, which makes the boot
 * follow real demand for every query in the app without any call site having to think about it.
 *
 * Pass `false` to *observe* without starting anything: the query still subscribes to the shared
 * ['db-ready'] cache entry and reports an error raised by a real consumer, but fetches nothing
 * itself. That is what `DataErrorBanner` wants — it renders on every route, including the ones
 * (Home, /data, 404) that serve entirely from precomputed JSON and never touch the Parquet.
 */
export function useDbReady(enabled = true) {
  return useQuery({ queryKey: ['db-ready'], queryFn: () => getDB().then(() => true), retry: 1, enabled });
}

/** Headline KPIs + snapshot list (static JSON — works even if DuckDB/Parquet fail to load). */
export function useSummary() {
  return useQuery({ queryKey: ['summary'], queryFn: () => fetchData<Summary>('summary.json') });
}

/** Where an old address leads: the key a person split in two by a changed hire date now has
 *  (scripts/lib/identity), or null. Only fetched for an address with no records. */
export function usePersonAlias(key: string, enabled: boolean) {
  return useQuery({
    queryKey: ['person-aliases'], queryFn: () => fetchData<Record<string, string>>('person-aliases.json'),
    staleTime: Infinity, retry: false, enabled, select: (m) => m[key] ?? null,
  });
}

/** Every step's continuing raises, campus-wide (scripts/lib/raise-steps.mjs) — what a person's raises
 *  are compared against. Static and small, so it never waits on DuckDB. */
export function useRaiseSteps() {
  return useQuery({ queryKey: ['raise-steps'], queryFn: () => fetchData<RaiseSteps>('raise-steps.json'), staleTime: Infinity, retry: false });
}

/** Titles and divisions for search (scripts/lib/search-index.mjs), fetched when a search box is first
 *  focused so they answer before the database loads. */
export function useSearchIndex(enabled: boolean) {
  return useQuery({ queryKey: ['search-index'], queryFn: () => fetchData<SearchIndex>('search-index.json'), staleTime: Infinity, retry: false, enabled });
}

/** Each step's department renames, mergers and endings (departments.json) — the Data page's alone. */
export function useDepartmentChanges() {
  return useQuery({ queryKey: ['departments'], queryFn: () => fetchData<DepartmentChanges>('departments.json'), staleTime: Infinity, retry: false });
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** A snapshot's month in full, as a reader says it: "September 2026". */
export const fullMonth = (date: string | null | undefined) =>
  date ? `${MONTHS[Number(String(date).slice(5, 7)) - 1] ?? ''} ${String(date).slice(0, 4)}`.trim() : '';

export interface Release {
  latest: Summary['snapshots'][number];
  previous: Summary['snapshots'][number] | null;
  /** "September 2026". */
  month: string;
  /** The salary ranges came out with this release (reference-status `released_with`). */
  rangesUpdated: boolean;
  ref: ReferenceStatus | undefined;
  /** Divisions this release formed from whole departments of others. */
  reorganizations: Reorganization[];
  /** The day it went up on the site (data/releases.json), where recorded. */
  published: string | null;
  /** Still new: within NEW_DAYS of `published` (lib/release). Every "New" in the app reads this. */
  isNew: boolean;
}

/**
 * The newest release, and what came with it. Everything that announces new data reads it. Only the day it
 * went up is written down by hand (data/releases.json), because nothing else in the data knows it: when
 * the next workbook lands, the next release is the one described, and it is "new" for 30 days from that
 * day (`isNewRelease`), with nothing to remember to take out.
 */
export function useRelease(): Release | null {
  const { data: summary } = useSummary();
  const { data: ref } = useReferenceStatus();
  const snaps = summary?.snapshots ?? [];
  const latest = snaps[snaps.length - 1];
  if (!latest) return null;
  return {
    latest,
    previous: snaps.length > 1 ? snaps[snaps.length - 2] : null,
    month: fullMonth(latest.date),
    rangesUpdated: !!ref?.released_with && ref.released_with === latest.id,
    ref,
    reorganizations: (summary?.reorganizations ?? []).filter((r) => r.to_id === latest.id),
    published: latest.published ?? null,
    isNew: isNewRelease(latest.published, latest.date),
  };
}

/**
 * The newest step's most common raise, from raise-steps.json (0.1% bins, continuing staff, `metric`):
 * a pay-plan step shows as one bin holding most people. `share` of `n` got exactly `raise`.
 */
export function useLatestStep(metric: 'fte' | 'full' = 'fte') {
  const { data } = useRaiseSteps();
  const steps = data?.metrics[metric] ?? [];
  const st = steps[steps.length - 1];
  if (!st || !data) return null;
  const total = st.hist.reduce((t, [, c]) => t + c, 0);
  const [k, c] = st.hist.reduce((best, h) => (h[1] > best[1] ? h : best), [0, 0] as [number, number]);
  return total ? { from_id: st.from_id, to_id: st.to_id, n: total, raise: k * data.hist_step, share: c / total, median: st.med } : null;
}

export function useManifest() {
  return useQuery({ queryKey: ['manifest'], queryFn: () => fetchData<Manifest>('manifest.json') });
}

/**
 * Precomputed landing-page stats (see scripts/build-data.mjs). Lets Home render without booting
 * DuckDB-WASM. `retry: false` so a missing artifact (e.g. local dev before `npm run data`) fails
 * fast and Home can fall back to live SQL instead of retrying a 404.
 */
export function useHomeStats() {
  return useQuery({ queryKey: ['home-stats'], queryFn: () => fetchData<HomeStats>('home-stats.json'), retry: false });
}

/** One grade on one schedule as grades.json carries it — a range, or a minimum only (lib/bands). */
export interface GradeRange extends GradeBand {
  effective_year: number | null;
}

/** Pay-band reference (grade → range); empty array if none provided. */
export function useGrades() {
  return useQuery({ queryKey: ['grades'], queryFn: () => fetchData<GradeRange[]>('grades.json') });
}

export interface ReferenceStatus {
  generated_at: string;
  /** Grades published with a range (a minimum and a maximum). */
  grades_count: number;
  /** Grades published with a minimum only. */
  floors_count?: number;
  max_effective_year: number | null;
  latest_snapshot_year: number | null;
  /** Latest-snapshot rows carrying a grade in the source — the population the reference should band. */
  graded_rows: number;
  /** Of those, how many matched a grade's range in the reference table. */
  matched_rows: number;
  /** matched_rows / graded_rows, or null when nothing in the snapshot carries a grade. */
  coverage: number | null;
  /** Of the graded rows, how many matched a grade's minimum only. */
  floor_rows?: number;
  floor_coverage?: number | null;
  /** The day the newest figures were read from HR (it states no effective date), and where. */
  retrieved_at?: string | null;
  source_url?: string | null;
  /** The day the newest figures took effect, where the university announced one (HR's page states none), and the
   *  announcement. */
  effective_at?: string | null;
  effective_source?: string | null;
  /** The median change in range minimum between the two newest years of figures, e.g. 0.03. */
  structure_change?: number | null;
  /** The newest snapshot dated on or before `retrieved_at`: the release the ranges came out with. */
  released_with?: string | null;
  status: 'ok' | 'stale' | 'missing' | 'sparse';
}

/** Freshness *and* coverage of the pay-band reference table (drives the pay-band banner). */
export function useReferenceStatus() {
  return useQuery({ queryKey: ['ref-status'], queryFn: () => fetchData<ReferenceStatus>('reference-status.json') });
}

/** Run an arbitrary SQL query against the Parquet via DuckDB-WASM. */
export function useSql<T = Record<string, unknown>>(
  key: readonly unknown[],
  sql: string,
  enabled = true
) {
  // Booting DuckDB is this app's single largest cost, so it follows demand: a query that will not
  // run must not pay for it. Threading the same `enabled` through means Home — whose eight queries
  // are all gated behind `needsSql` — loads nothing, while any page that really queries still marks
  // the dataset as needed so `DataErrorBanner` has something to observe.
  useDbReady(enabled);
  // Include the SQL text in the key so changing a query without changing its key can't serve stale data.
  return useQuery({ queryKey: ['sql', ...key, sql], queryFn: () => query<T>(sql), enabled });
}

/**
 * The landing timeline (lib/timeline): everyone in every snapshot, as two queries read as columns. Asked for
 * once, the first time a reader plays or picks a snapshot; kept for the visit.
 */
export function useTimeline(snaps: readonly { id: string; label: string }[], names: readonly string[], enabled: boolean) {
  useDbReady(enabled);
  return useQuery({
    queryKey: ['timeline', snaps.map((s) => s.id).join(','), names.join('|')],
    enabled: enabled && snaps.length > 1 && names.length > 0,
    staleTime: Infinity,
    queryFn: async () => {
      const ids = snaps.map((s) => s.id);
      const keys = await queryColumns(timelineKeysSql(ids), ['person_key']);
      const cols = await queryColumns(timelineSql(ids, names), ['snap', 'id', 'pay', 'kind']);
      return buildTimeline(cols as unknown as Parameters<typeof buildTimeline>[0], Array.from(keys.person_key as ArrayLike<string>), snaps, names);
    },
  });
}

/** The active snapshot id, resolving the `latest` default from the summary. */
export function useActiveSnapshotId(): string | undefined {
  const { activeSnapshot } = useControls();
  const { data } = useSummary();
  const latest = data?.snapshots[data.snapshots.length - 1]?.id;
  return activeSnapshot ?? latest;
}

/**
 * The active snapshot's human label ("Mar 2026") — the counterpart to `useActiveSnapshotId()` for
 * anything a reader sees. A snapshot-scoped chart needs this to say what period it describes; the
 * id ("2026-03") is a key, not a date anyone should be shown.
 */
export function useActiveSnapshotLabel(): string | undefined {
  const id = useActiveSnapshotId();
  const { data } = useSummary();
  return data?.snapshots.find((s) => s.id === id)?.label;
}
