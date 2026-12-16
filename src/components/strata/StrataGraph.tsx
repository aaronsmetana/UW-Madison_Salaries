import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent as ReactMouseEvent, type MutableRefObject, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { ActionIcon, Button, CloseButton, FocusTrap, Loader, Popover, Slider, Stack, Text } from '@mantine/core';
import { useMediaQuery } from '@mantine/hooks';
import { IconAdjustmentsHorizontal, IconArrowsMaximize, IconPlayerPauseFilled, IconPlayerPlayFilled, IconPlayerSkipForwardFilled, IconX, IconZoomIn, IconZoomOut } from '@tabler/icons-react';
import { CATCH_UP, COLS, COL_DOLLARS, COUNTDOWN_S, FADE_MS, FAST_MS, FLOORS, MAG_COLS, MAG_LEFT_MAX, colHeight, floorLabel, floorOf, floorPay, magLeftFor, pacePlan, placePins, seatedSlots, shareAt, stagedSlots, standingIn, strataFromCounts, type Pace, type StepMode, type Strata, type StrataCounts } from '../../lib/strata';
import { StrataField, LENS_R, LOUPE_ZOOM, colTopY, layoutStrata, payX, slotPlace, type Dim, type Follow, type LensHit, type Places, type Spot, type Step, type StepPhase, type StrataFieldHandle, type StrataLayout, type StrataView } from './StrataField';
import { snapStats, stepKinds, strataFromPeople, type Timeline, type TimelineStrata } from '../../lib/timeline';
import { medianOf } from '../../lib/homePeople';
import { measureText, placeNearLabels } from '../../lib/labelLayout';
import { MOTION, prefersReducedMotion } from '../../lib/motion';
import { fmtK, categoryInk } from '../../lib/chartStyle';
import { num, usd, vsCampus } from '../../lib/format';
import { useReveal } from '../PersonReveal';
import { SegmentedToggle } from '../SegmentedToggle';
import { TimelineChip } from './TimelineChip';
import type { ChipInput } from '../../lib/timelineChip';
import { Eyebrow } from '../Eyebrow';
import type { ShownPerson } from '../SearchBox';
import type { Emphasis } from '../../lib/homePeople';
import { Z } from '../../lib/layers';
import { ICON } from '../../lib/ui';

/**
 * The landing graph (mockup 3a): everyone paid, one square each, in $5k columns sorted by salary and coloured by
 * employment type (StrataField), under percentile pins and over a salary axis with the median marked;
 * a lens that magnifies where the pointer is, with a readout and the person under it; a filter that lights
 * its own people where they stand and fades the rest; the pile past the cap, which unrolls to show each of
 * its people at their own pay on an axis run out to the top salary; and the page's full-page view of it.
 */

/** The plot's height on a phone, and wider: a wide plot grows with its width (PLOT_ASPECT) up to `most`. */
const PLOT_H = { phone: 300, wide: 400, most: 520 };
const PLOT_ASPECT = 0.3;
/** The pins' labels: three rows over the skyline, this tall each, and the room under them. */
const PIN_ROW = 17;
const PIN_ROWS = 3;
const PIN_BAND = PIN_ROWS * PIN_ROW + 6;
/** Magnified, the strip over the plot (3a's minimap): the window's name, the whole distribution's bars, its axis. */
const STRIP = { label: 16, bars: 30, axis: 16 };
const STRIP_BAND = STRIP.label + STRIP.bars + STRIP.axis + 8;
const PIN_FONT = 13;
/** An axis label's least pitch, CSS px. */
const AXIS_LABEL_W = 56;
const TICK_STEPS = [25_000, 50_000, 100_000];
/** Full page: the room kept round the panel, and how long it grows and shrinks. */
const FULL_PAD = { phone: 8, wide: 16 };
const FULL_MS = 240;
const PANEL_RADIUS = 16;
/** A held finger: how long before the lens comes up, and how far above the finger it then sits. */
const HOLD_MS = 450;
const HOLD_LIFT = 28;
/** The person card's width, CSS px. */
const CARD_W = 290;
const CARD_H = 200;
/** A search's people named on the graph: the label's line, its padding, its widest, its type size. */
const FOUND_LABEL = { h: 19, pad: 16, maxW: 180, font: 12 } as const;
/** Unrolled, the readout counts the people this far either side of the pay under the lens. */
const TAIL_READ = 25_000;
/** A pay on the unrolled tail's axis: millions as millions. */
const fmtTail = (v: number) => (v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(2).replace(/\.?0+$/, '')}M` : fmtK(v));

/** The timeline under the plot (lib/timeline): the snapshots, oldest first; everyone in each once asked for;
 *  and who each one is in a snapshot, by key, once its names are asked for. */
export interface GraphTimeline {
  snaps: readonly { id: string; label: string }[];
  data: Timeline | 'loading' | 'error' | null;
  onWant: () => void;
  names: { snap: number; who: ReadonlyMap<string, { name: string; title: string | null; school: string | null; department?: string | null }> } | null;
  onWantNames: (snap: number) => void;
}
/** A snapshot's label without its note: "Nov 2021 (Pre-TTC)" is "Nov 2021" at the track's end. */
const bareLabel = (l: string) => l.replace(/\s*\(.*\)\s*$/, '');
/** A person's pay across the snapshots (3a): an accent line through each one they were paid in, a gap where they
 *  were not, the snapshot shown its larger point; the first and last snapshots named under it. */
function CardSpark({ series, now, first, last }: { series: readonly (number | null)[]; now: number; first: string; last: string }) {
  const w = CARD_W - 28, h = 28, pad = 4;
  const vals = series.filter((v): v is number => v != null && v > 0);
  if (!vals.length) return null;
  const lo = Math.min(...vals), hi = Math.max(...vals), n = series.length;
  const x = (k: number) => pad + ((w - 2 * pad) * k) / Math.max(1, n - 1);
  const y = (v: number) => (hi === lo ? h / 2 : h - pad - ((h - 2 * pad) * (v - lo)) / (hi - lo));
  let d = '';
  let pen = false;
  series.forEach((v, k) => { if (v == null || v <= 0) { pen = false; return; } d += `${pen ? 'L' : 'M'}${x(k).toFixed(1)} ${y(v).toFixed(1)}`; pen = true; });
  return (
    <div className="strata-card-spark" data-points={vals.length}>
      <svg width={w} height={h} aria-hidden>
        <path d={d} className="strata-card-spark-line" />
        {series.map((v, k) => (v != null && v > 0 ? (
          <rect key={k} className="strata-card-spark-dot" data-now={k === now || undefined}
            x={x(k) - (k === now ? 3.5 : 1.75)} y={y(v) - (k === now ? 3.5 : 1.75)} width={k === now ? 7 : 3.5} height={k === now ? 7 : 3.5} />
        ) : null))}
      </svg>
      <div className="strata-card-spark-ends"><span>{first}</span><span>{last}</span></div>
    </div>
  );
}

/** The loupe's rim stays this far inside the plot, CSS px (its shadow may reach past). */
const LENS_MARGIN = 4;
/** Play pointed at with a mouse this long, and the timeline starts loading ahead of the click. */
const PLAY_POINT_MS = 150;
/** The least plot, CSS px, that has room in its corner for the snapshot's name, large. */
const WHEN_MIN_W = 640;
/** The count scale's lines: at the smallest of these steps, in people, that keeps them this far apart, CSS px. */
const SCALE_STEPS = [100, 200, 250, 500, 1000, 2000, 2500, 5000, 10_000];
const SCALE_MIN_GAP = 64;
/** Play, starting over from the first snapshot, rests at least this long there before going on. */
const PLAY_RESTART_MS = 700;
/** Play's speeds (3a): Fast, a snapshot every quarter second; Medium and Slow stage each step. */
const PACES: { id: Pace; label: string }[] = [{ id: 'slow', label: 'Slow' }, { id: 'medium', label: 'Medium' }, { id: 'fast', label: 'Fast' }];
/** How a step shows (3a): who moved up, down, joined and left, or everyone in their type's colour. */
const MODES: { id: StepMode; label: string }[] = [{ id: 'change', label: 'Raises & cuts' }, { id: 'type', label: 'Type' }];
/** Slow's countdown, seconds: the reader's choice, within these. */
const COUNTDOWN_RANGE = [1, 8] as const;

/** Whose a square is, as the lens's card names them. */
export interface DotWho {
  key: string;
  name: string;
  title: string | null;
  school: string | null;
  department?: string | null;
  pay: number | null;
  /** Their pay in the snapshot before: null if they were not in it, undefined where that is not known. */
  prev?: number | null;
  /** That snapshot's name ("Mar 2026"). */
  prevLabel?: string;
  /** 1 + how many are paid more, of `total`. */
  rank?: number;
  total?: number;
  /** How many are paid less: their standing is that share of the others (lib/stats `percentile`). */
  below?: number;
}
export type WhoIs = (field: 'main' | 'pile', index: number) => DotWho | null;
/** A person the search is showing who is on the graph: where their square is. */
export interface FoundPerson extends ShownPerson { spot: Spot }
/** The group a filter picks out: its name, and — once its people are in — which squares it lights. */
export type GraphGroup = { name: string; pending: true } | ({ name: string; pending: false } & Emphasis);

/**
 * The keyframes that grow a full-page panel out of its place on the page (`from`) into the box it fills
 * (`to`): moved over `from` and clipped to its size, then opened out — never scaled, which would skew every
 * measurement inside it while it played.
 */
function flipFrames(from: DOMRect, to: DOMRect): Keyframe[] {
  const dx = from.left + from.width / 2 - (to.left + to.width / 2);
  const dy = from.top + from.height / 2 - (to.top + to.height / 2);
  const cx = Math.max(0, (to.width - from.width) / 2);
  const cy = Math.max(0, (to.height - from.height) / 2);
  return [
    { transform: `translate(${dx}px, ${dy}px)`, clipPath: `inset(${cy}px ${cx}px ${cy}px ${cx}px round ${PANEL_RADIUS}px)` },
    { transform: 'none', clipPath: `inset(0px 0px 0px 0px round ${PANEL_RADIUS}px)` },
  ];
}

const NO_FOUND: FoundPerson[] = [];
const NO_SNAPS: GraphTimeline['snaps'] = [];

/** Everyone from the $1k bins alone (an older build without the per-$100 counts): one kind, no pile types. */
function strataFromBins(bins: readonly { bucket: number; n: number }[], overflow: number): Strata | null {
  if (!bins.length) return null;
  const lo100 = Math.floor(bins[0].bucket / 100);
  const counts: number[] = [];
  for (const b of bins) {
    const at = Math.floor(b.bucket / 100) - lo100;
    while (counts.length < at) counts.push(0);
    counts.push(b.n);
  }
  const pc: StrataCounts = { lo100, counts, categories: [{ name: 'Everyone', over: overflow, counts }] };
  return strataFromCounts(pc);
}

export function StrataGraph({
  bins, payCounts, p25: p25Base, median: medianBase, p75: p75Base, cap, overflow, headcount: headcountBase, snapshotLabel: labelBase,
  found: foundBase = NO_FOUND, activeKey = null, openRef, search, onFullChange, group = null, previewing = false, onClearGroup, onPeel,
  openFullRef, startFull = false, whoIs: whoIsBase = null, onWantWho, searchOpenRef, timeline = null, columnPeak = null, prevMedian: prevMedianBase = null,
  prevLabel: prevLabelBase = null, since = null,
}: {
  bins: readonly { bucket: number; n: number }[];
  payCounts?: StrataCounts | null;
  p25: number | null;
  median: number | null;
  p75: number | null;
  cap: number | null;
  overflow: number | null;
  headcount: number | null;
  snapshotLabel?: string | null;
  /** The people the search is showing who are on the graph: their squares are marked. */
  found?: FoundPerson[];
  /** The person the search list is on: their name is shown over their square. */
  activeKey?: string | null;
  /** Set to open a found person from their square (the search's pick calls it); false if not shown. */
  openRef?: MutableRefObject<((key: string) => boolean) | null>;
  /** The full page's own search box. */
  search?: ReactNode;
  onFullChange?: (full: boolean) => void;
  /** What a filter picks out: its people are lit where they stand and the rest fade. */
  group?: GraphGroup | null;
  /** The group is a row the reader is resting on in the search's list: shown, but not yet a filter to take off. */
  previewing?: boolean;
  /** Takes the group off (the toolbar chip's ×); absent where the group cannot be taken off here. */
  onClearGroup?: () => void;
  /** Asked first when Escape would close full page: true if it took a filter off instead. */
  onPeel?: () => boolean;
  openFullRef?: MutableRefObject<(() => void) | null>;
  /** Open full page as soon as the panel is drawn: the address asked for it (`?view=full`, I9). */
  startFull?: boolean;
  /** Whose a square is: 'loading' until the page has looked them up, which it does when first asked. */
  whoIs?: WhoIs | 'loading' | null;
  onWantWho?: () => void;
  /** True while the full page's search has its list open over the graph: a press then only puts it away. */
  searchOpenRef?: MutableRefObject<boolean>;
  timeline?: GraphTimeline | null;
  /** The most people in one $5k column in any snapshot (home-stats `column_peak`): the scale every snapshot is
   *  drawn to, so a person stands the same height in each. */
  columnPeak?: number | null;
  /** The snapshot before the latest: its median and name, for the median's change. */
  prevMedian?: number | null;
  prevLabel?: string | null;
  /** How far the median has come since the first snapshot, for the line beside Play: the rise, whole percent; the
   *  first snapshot's year; and whether it is measured like for like (lib `median_prior`). */
  since?: { up: number; year: string; likeForLike: boolean; prices: number | null } | null;
}) {
  const phone = useMediaQuery('(max-width: 30em)', false, { getInitialValueInEffect: false }) ?? false;
  const canHover = useMediaQuery('(hover: hover)', true, { getInitialValueInEffect: false }) ?? true;
  const reveal = useReveal();
  const [dpr] = useState(() => Math.min(2, typeof window === 'undefined' ? 1 : window.devicePixelRatio || 1));
  const summaryId = useId();

  const baseStrata = useMemo(
    () => (payCounts?.counts.length ? strataFromCounts(payCounts) : null) ?? strataFromBins(bins, overflow ?? 0),
    [payCounts, bins, overflow],
  );

  // ── The timeline (lib/timeline) ──
  // The snapshot shown, by its place in `snaps`: null for the latest as the page opens, drawn from the counts.
  // Once the timeline is asked for, every snapshot — the latest too — is drawn from its people, so a step can
  // carry each person from one to the next.
  const snaps = timeline?.snaps ?? NO_SNAPS;
  const lastSnap = snaps.length - 1;
  const tl = timeline && typeof timeline.data === 'object' ? timeline.data : null;
  const [at, setAt] = useState<number | null>(null);
  // Where the last step set off from: back to an earlier snapshot is a cross-fade.
  const [stepFrom, setStepFrom] = useState<number | null>(null);
  const [playing, setPlaying] = useState(false);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  // How fast (3a): Slow and Medium stage each step — its people move, a countdown holds them, they re-sort — and
  // Fast goes straight through, a snapshot every quarter second. Read by a step as it is made (refs), so a change
  // of speed never restarts the one in flight. Medium to start (I11): Fast ran the whole timeline in about 2.5 s.
  const [pace, setPace] = useState<Pace>('medium');
  // How a step shows (3a): raises and cuts, or employment type. By type to start: Play's first run then keeps the
  // colours and the legend the page opened with, a second a snapshot (lib/strata `PACES`). Raises and cuts recolours
  // everyone and stages each step over four seconds — the closer look, for whoever asks for it.
  const [mode, setMode] = useState<StepMode>('type');
  // The settings (3a's tweaks): each column by type then salary, or by salary alone; and Slow's countdown, seconds.
  // By type to start (H5): by salary alone the five types' colours were threaded through every column, and how
  // many of each a column holds could not be read at a glance; by type, each column stands in bands of colour.
  const [byType, setByType] = useState(true);
  const sortWords = byType ? 'type, then salary' : 'salary';
  const [countdown, setCountdown] = useState(COUNTDOWN_S);
  const paceRef = useRef(pace), modeRef = useRef(mode), countdownRef = useRef(countdown);
  paceRef.current = pace;
  modeRef.current = mode;
  countdownRef.current = countdown;
  // Bumped when the speed changes: a step held for its countdown goes on to the re-sort.
  const [skipHold, setSkipHold] = useState(0);
  // The step's phase, from the field: moving, held, re-sorting.
  const [phase, setPhase] = useState<StepPhase | null>(null);
  const [moving, setMoving] = useState(false);
  // Play's rest before the next snapshot, for the status chip.
  const [rest, setRest] = useState<{ start: number; end: number; next: string } | null>(null);
  // Everyone on the way to another view, for the status chip.
  const [switching, setSwitching] = useState(false);
  // The snapshot last landed in, when, and the pause its pace then asked for: Play and each catch-up step go on
  // from there. A layout simply there again (a resize, a filter) is no new landing.
  const [landed, setLanded] = useState<{ at: number | null; t: number; re: number } | null>(null);
  // Paused part way through playing: Play then reads "Resume".
  const [paused, setPaused] = useState(false);
  // A snapshot asked for before the timeline was in, or before the field had been drawn from people.
  const [goal, setGoal] = useState<{ to: number; play: boolean } | null>(null);
  const restartRef = useRef(false);
  const cacheRef = useRef<{ tl: Timeline | null; by: Map<number, TimelineStrata> }>({ tl: null, by: new Map() });
  const strataAt = useCallback((i: number) => {
    if (!tl) return null;
    if (cacheRef.current.tl !== tl) cacheRef.current = { tl, by: new Map() };
    let st = cacheRef.current.by.get(i);
    if (!st) cacheRef.current.by.set(i, (st = strataFromPeople(tl.at[i], tl.names, cap ?? 250_000)));
    return st;
  }, [tl, cap]);
  const tStrata = useMemo(() => (at == null ? null : strataAt(at)), [strataAt, at]);
  const strata: Strata | null = tStrata ?? baseStrata;
  // One scale for every snapshot: room for the tallest $5k column in any of them (the build's figure). Each fitted
  // to its own tallest drew the same headcount taller in one than the next, and a step moved every square with
  // the scale, not only the people whose pay moved. In $5k columns the snapshots' tallest differ by a few hundred
  // (1,621–2,099), so the tallest in any fits them all — where $1k columns' pay-floor spikes did not.
  const scalePeak = columnPeak ?? 0;
  const stats = useMemo(() => (tl && at != null ? snapStats(tl.at[at], tl.names.length, cap ?? 250_000) : null), [tl, at, cap]);
  // The snapshot before the one shown, for the median's change: from its people once the timeline is in.
  const prevStats = useMemo(() => (tl && at != null && at > 0 ? snapStats(tl.at[at - 1], tl.names.length, cap ?? 250_000) : null), [tl, at, cap]);
  const prevMedian = at != null ? (at > 0 ? prevStats?.median ?? null : null) : prevMedianBase;
  const prevLabel = at != null ? (at > 0 ? snaps[at - 1]?.label ?? null : null) : prevLabelBase;
  const p25 = stats ? stats.p25 : p25Base;
  const median = stats ? stats.median : medianBase;
  const p75 = stats ? stats.p75 : p75Base;
  const headcount = stats ? stats.headcount : headcountBase;
  const snapshotLabel = at != null ? snaps[at]?.label ?? labelBase : labelBase;
  // The legend's types, each with its people and median: the counts' for the latest, the snapshot's own after.
  // `kind` is the type's place in the field's names, which the legend isolates by.
  const cats = useMemo(() => {
    if (stats && tl) return tl.names.map((name, kind) => ({ name, kind, n: stats.byKind[kind].n, median: stats.byKind[kind].median })).filter((c) => c.n > 0);
    return payCounts?.categories?.length
      ? payCounts.categories.map((c, kind) => ({ name: c.name, kind, n: (c as { n?: number }).n ?? 0, median: (c as { median?: number }).median ?? null }))
      : null;
  }, [stats, tl, payCounts]);
  const kindInks = useMemo(() => (strata?.names ?? []).map((n) => (n === 'Everyone' ? 'var(--mantine-color-accent-6)' : categoryInk(n))), [strata]);
  const total = headcount ?? (strata ? strata.col.length + strata.pileKind.length : 0);
  // Each person's square in the snapshot shown: by their number, 1 + index under the cap, −1 − index in the pile.
  const keyId = useMemo(() => (tl ? new Map(tl.keys.map((k, i) => [k, i])) : null), [tl]);
  const whereOf = useMemo(() => {
    if (!tStrata || !tl) return null;
    const w = new Int32Array(tl.keys.length);
    tStrata.mainId.forEach((id, i) => { w[id] = i + 1; });
    tStrata.pileId.forEach((id, j) => { w[id] = -(j + 1); });
    return w;
  }, [tStrata, tl]);
  const spotOfKey = useCallback((key: string): Spot | null => {
    const id = keyId?.get(key);
    if (id == null || !whereOf) return null;
    const v = whereOf[id];
    return v > 0 ? { field: 'main', index: v - 1 } : v < 0 ? { field: 'pile', index: -v - 1 } : null;
  }, [keyId, whereOf]);
  // The search's people, where they are in the snapshot shown (and not marked in one they were not in).
  const found = useMemo(
    () => (tStrata ? foundBase.flatMap((f) => { const sp = spotOfKey(f.person_key); return sp ? [{ ...f, spot: sp }] : []; }) : foundBase),
    [tStrata, foundBase, spotOfKey],
  );

  // ── Following a person (3a §9) ──
  // A click on someone's square follows them: by their key, so they are found in any snapshot — and in the
  // latest drawn from the counts, which carry no names, by the square clicked.
  const [follow, setFollow] = useState<{ key: string; name: string; title: string | null; spot: Spot; pay: number | null } | null>(null);
  const followId = follow && keyId ? keyId.get(follow.key) ?? null : null;
  const followSpot = useMemo<Spot | null>(() => (follow ? (tStrata ? spotOfKey(follow.key) : follow.spot) : null), [follow, tStrata, spotOfKey]);
  const toggleFollow = (who: DotWho, spot: Spot) =>
    setFollow((f) => (f?.key === who.key ? null : { key: who.key, name: who.name, title: who.title, spot, pay: who.pay }));

  // The plot's width, measured; its height grows with it.
  const plotRef = useRef<HTMLDivElement>(null);
  const [plotW, setPlotW] = useState(0);
  // Whether the plot is in sight (3a): out of it, playing holds and every motion stops where it is.
  const [onScreen, setOnScreen] = useState(true);
  useLayoutEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const measure = () => setPlotW((w) => (Math.abs(w - el.clientWidth) < 0.5 ? w : el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  });
  const [full, setFull] = useState(false);
  // Watched whichever element the plot is now (it is drawn once there is something to draw, and again full page).
  const seenRef = useRef<{ el: HTMLElement; io: IntersectionObserver } | null>(null);
  useEffect(() => {
    const el = plotRef.current;
    if (!el || seenRef.current?.el === el || typeof IntersectionObserver === 'undefined') return;
    seenRef.current?.io.disconnect();
    const io = new IntersectionObserver(([e]) => setOnScreen(e.isIntersecting));
    io.observe(el);
    seenRef.current = { el, io };
  });
  useEffect(() => () => seenRef.current?.io.disconnect(), []);
  const [fullH, setFullH] = useState(0);
  const [pageH, setPageH] = useState(0);
  const baseH = phone ? PLOT_H.phone : Math.round(Math.min(PLOT_H.most, Math.max(PLOT_H.wide, plotW * PLOT_ASPECT)));
  const H = full && fullH > 0 ? fullH : baseH;

  // A type picked out by its chip in the legend: its people lit, the rest faded.
  const [solo, setSolo] = useState<number | null>(null);
  const litBase = group && !group.pending ? group : null;
  // A group is its people: in another snapshot, they are lit wherever they stand then (and not at all in one
  // they were not in), and counted and their median taken there.
  const lit = useMemo(() => {
    if (!litBase || !tStrata || !tl || !keyId) return litBase;
    const ids = new Uint8Array(tl.keys.length);
    for (const k of litBase.keys) { const id = keyId.get(k); if (id != null) ids[id] = 1; }
    const main = new Uint8Array(tStrata.col.length), pile = new Uint8Array(tStrata.pileKind.length);
    const pays: number[] = [];
    tStrata.mainId.forEach((id, i) => { main[i] = ids[id] ? 0 : 1; if (ids[id]) pays.push(tStrata.mainPay[i]); });
    tStrata.pileId.forEach((id, j) => { pile[j] = ids[id] ? 0 : 1; if (ids[id]) pays.push(tStrata.pilePay![j]); });
    pays.sort((a, b) => a - b);
    return { ...litBase, main, pile, count: pays.length, median: medianOf(pays), pays };
  }, [litBase, tStrata, tl, keyId]);
  const dim = useMemo<Dim | null>(() => {
    if (!strata || (!lit && solo == null)) return null;
    const main = new Uint8Array(strata.col.length), pile = new Uint8Array(strata.pileKind.length);
    for (let i = 0; i < main.length; i++) main[i] = (lit ? lit.main[i] ?? 1 : 0) | (solo != null && strata.kind[i] !== solo ? 1 : 0);
    for (let j = 0; j < pile.length; j++) pile[j] = (lit ? lit.pile[j] ?? 1 : 0) | (solo != null && strata.pileKind[j] !== solo ? 1 : 0);
    return { main, pile };
  }, [strata, lit, solo]);
  // The pile unrolled: its people at their own pay, the graph squeezed to its share of an axis to the top salary.
  const canUnroll = !!strata?.pilePay;
  const [unrolled, setUnrolled] = useState(false);
  useEffect(() => { if (!canUnroll) setUnrolled(false); }, [canUnroll]);
  // The histogram; the floors (3a), everyone in $10k bands stacked from the bottom up; or the histogram magnified,
  // a $30k window of it (`magLeft`, in dollars) six columns to the plot.
  // Everyone, at the latest, as the page opens — and still. It used to open magnified at the median under a title,
  // zoom out, then play the timeline through unasked: 47 seconds before the page was at rest, most of them showing
  // 2021's people under a heading that counts today's, and the 15 MB the timeline needs loaded on every first visit.
  const [view, setView] = useState<StrataView>('hist');
  const [magLeft, setMagLeft] = useState(0);
  const layoutOf = useCallback(
    (s: Strata) => layoutStrata(s, { W: plotW, H, top: view === 'magnify' ? STRIP_BAND : PIN_BAND + 4, dpr, phone, peak: scalePeak, view, magLeft, byType }, unrolled && canUnroll && view === 'hist'),
    [plotW, H, dpr, phone, unrolled, canUnroll, scalePeak, view, magLeft, byType],
  );
  // Each snapshot laid out once for the plot as it is: the step onto it, Fast's next step built ahead, and the places
  // a flow's curves pass through all share it.
  // A fresh cache whenever what a layout depends on changes (`layoutOf` is that): never one laid out for another plot.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layoutCache = useMemo(() => new WeakMap<Strata, StrataLayout>(), [layoutOf]);
  const layoutFor = useCallback((s: Strata) => {
    let L = layoutCache.get(s);
    if (!L) layoutCache.set(s, (L = layoutOf(s)));
    return L;
  }, [layoutCache, layoutOf]);
  const layout = useMemo(() => (strata && plotW > 0 ? layoutFor(strata) : null), [strata, plotW, layoutFor]);
  const tail = layout?.tail ?? null;
  // A change of view: everyone on the way to their place in the other (the status chip says so until they land).
  const viewWas = useRef<StrataView | null>(null);
  useEffect(() => {
    const v = layout?.view ?? null;
    if (viewWas.current && v && v !== viewWas.current && !prefersReducedMotion()) setSwitching(true);
    viewWas.current = v;
  }, [layout?.view]);
  // The floors last laid out, kept while they fade out on the way back to the histogram.
  const floorsRef = useRef<Pick<StrataLayout, 'floors' | 'floorX'> | null>(null);
  if (layout?.floors) floorsRef.current = { floors: layout.floors, floorX: layout.floorX };

  // The step onto this layout (3a §8): each person from their place in the one shown before (someone who joined
  // where they will stand), what they do — stay in their column (or floor), move up or down one, or join — and who
  // left, fading where they stood. Staged (raises and cuts, Slow or Medium), where each stands while the countdown
  // holds: who stayed in their old order, who came stacked on top (lib/strata `stagedSlots`); and for the re-sort's
  // ripple, each one's share of the way up their column once sorted. Only between two snapshots drawn from people;
  // anything else — the first time from the counts, a resize — is a layout of the same people, or simply there.
  // A change of mode plays the last step again in the new one (`again`).
  const shownRef = useRef<{ layout: StrataLayout; strata: Strata } | null>(null);
  const [again, setAgain] = useState<{ at: number; layout: StrataLayout } | null>(null);
  // A jump of several snapshots on: the last of them, while the quick steps between are taken (read by the step as
  // it is made, in this render).
  const [queue, setQueue] = useState<number | null>(null);
  const queueRef = useRef<number | null>(null);
  queueRef.current = queue;
  // Skipped on to the latest (Skip, beside Pause): a cross-fade straight there, as back to an earlier snapshot is.
  const [jump, setJump] = useState(false);
  const jumpRef = useRef(jump);
  jumpRef.current = jump;
  // A step from `was` (the snapshot shown before, as laid out) onto snapshot `at` (`B`, laid out `L1`), from snapshot
  // `stepFrom`; `replaying`, the last one again in another mode.
  const makeStep = useCallback((was: { strata: Strata; layout: StrataLayout } | null, B: TimelineStrata | null, L1: StrataLayout | null,
    at: number | null, stepFrom: number | null, replaying: boolean): Step | null => {
    if (!L1 || !was || !tl || !B || was.strata === B || !('mainId' in was.strata)) return null;
    const A = was.strata as TimelineStrata, L0 = was.layout;
    const N = tl.keys.length, n = B.mainId.length, m = B.pileId.length;
    const ox = new Float64Array(N).fill(NaN), oy = new Float64Array(N), prev = new Int32Array(N);
    A.mainId.forEach((id, i) => { ox[id] = L0.mx[i]; oy[id] = L0.my[i]; prev[id] = L0.main.slot[i]; });
    A.pileId.forEach((id, j) => { ox[id] = L0.px[j]; oy[id] = L0.py[j]; prev[id] = L0.pile.slot[j]; });
    const floors = L1.view === 'floors';
    const k = stepKinds(A, B, N, floors);
    const stays = new Uint8Array(N);
    const from = (ids: Int32Array, X: Float64Array, Y: Float64Array) => {
      const fx = new Float64Array(ids.length), fy = new Float64Array(ids.length);
      ids.forEach((id, i) => {
        stays[id] = 1;
        if (Number.isNaN(ox[id])) { fx[i] = X[i]; fy[i] = Y[i]; } else { fx[i] = ox[id]; fy[i] = oy[id]; }
      });
      return { fx, fy };
    };
    const fm = from(B.mainId, L1.mx, L1.my), fp = from(B.pileId, L1.px, L1.py);
    // Who left, where they stood: counted, then written straight into their arrays (built four times a second at
    // Fast, so in loops — a mapping function or a list of numbers boxed each place it held).
    let left = 0;
    for (let i = 0; i < A.mainId.length; i++) if (!stays[A.mainId[i]]) left++;
    for (let j = 0; j < A.pileId.length; j++) if (!stays[A.pileId[j]]) left++;
    const gx = new Float64Array(left), gy = new Float64Array(left), gk = new Uint8Array(left);
    let g = 0;
    for (let i = 0; i < A.mainId.length; i++) if (!stays[A.mainId[i]]) { gx[g] = L0.mx[i]; gy[g] = L0.my[i]; gk[g++] = A.kind[i]; }
    for (let j = 0; j < A.pileId.length; j++) if (!stays[A.pileId[j]]) { gx[g] = L0.px[j]; gy[g] = L0.py[j]; gk[g++] = A.pileKind[j]; }
    // Back to an earlier snapshot, a cross-fade (3a); and on to the latest, when skipped there.
    const fade = !replaying && stepFrom != null && at != null && (at < stepFrom || jumpRef.current);
    const md = modeRef.current, full = pacePlan(paceRef.current, md, countdownRef.current);
    // A catch-up step (a jump of several on): quickly, straight there.
    const quick = queueRef.current != null;
    const plan = quick ? { mv: Math.max(FAST_MS, Math.round(full.mv * CATCH_UP)), cd: 0, so: 0, re: 0, staged: false } : full;
    // Each square's group — its column (the pile after the last), or its floor — and how many stand in each.
    const group = new Int16Array(n + m), size = new Int32Array(Math.max(COLS, FLOORS) + 1);
    for (let i = 0; i < n; i++) size[(group[i] = floors ? floorOf(B.mainPay[i]) : B.col[i])]++;
    for (let j = 0; j < m; j++) size[(group[n + j] = floors ? FLOORS - 1 : COLS)]++;
    const rank = { main: new Float32Array(n), pile: new Float32Array(m) };
    for (let i = 0; i < n; i++) rank.main[i] = L1.main.slot[i] / Math.max(1, size[group[i]]);
    for (let j = 0; j < m; j++) rank.pile[j] = L1.pile.slot[j] / Math.max(1, size[group[n + j]]);
    let mid: Step['mid'] = null;
    if (plan.staged && !fade && !L1.tail) {
      const K = new Uint8Array(n + m), P = new Int32Array(n + m), key = new Uint32Array(n + m);
      K.set(k.main);
      K.set(k.pile, n);
      B.mainId.forEach((id, i) => { P[i] = prev[id]; });
      B.pileId.forEach((id, j) => { P[n + j] = prev[id]; });
      key.set(B.key);
      key.set(B.pileKey, n);
      // Columns: who stayed in their old order underneath. The floors: who stayed in their very seats.
      const slots = floors ? seatedSlots(group, K, P, key, L1.grid.per) : stagedSlots(group, K, P, key);
      const mx = new Float64Array(n), my = new Float64Array(n), px = new Float64Array(m), py = new Float64Array(m);
      for (let i = 0; i < n + m; i++) {
        const pt = slotPlace(L1, group[i], slots[i]);
        if (i < n) { mx[i] = pt.x; my[i] = pt.y; } else { px[i - n] = pt.x; py[i - n] = pt.y; }
      }
      mid = { mx, my, px, py };
    }
    // Fast (3a §10): one flow — each person on a curve through where they were a snapshot before and where they will
    // be next, while playing on.
    let flow: Step['flow'] = null;
    if (paceRef.current === 'fast' && queueRef.current == null && !fade) {
      const placesAt = (s: number): Places | null => {
        const st = s >= 0 && s <= lastSnap ? strataAt(s) : null;
        if (!st) return null;
        const L = layoutFor(st), x = new Float64Array(N).fill(NaN), y = new Float64Array(N).fill(NaN);
        st.mainId.forEach((id, i) => { x[id] = L.mx[i]; y[id] = L.my[i]; });
        st.pileId.forEach((id, j) => { x[id] = L.px[j]; y[id] = L.py[j]; });
        const pick = (ids: Int32Array, P: Float64Array) => { const out = new Float64Array(ids.length); for (let i = 0; i < ids.length; i++) out[i] = P[ids[i]]; return out; };
        return { mx: pick(B.mainId, x), my: pick(B.mainId, y), px: pick(B.pileId, x), py: pick(B.pileId, y) };
      };
      const on = playingRef.current && !replaying && stepFrom != null && at === stepFrom + 1;
      flow = { pm: on ? placesAt(stepFrom! - 1) : null, p2: on ? placesAt(at! + 1) : null };
    }
    return {
      to: L1, fade, from: { mx: fm.fx, my: fm.fy, px: fp.fx, py: fp.fy }, mid, kind: { main: k.main, pile: k.pile }, rank,
      ghosts: { x: gx, y: gy, kind: gk }, plan, mode: md, counts: k.counts, flow, quick,
    };
    // The pace, mode, catch-up, skip and play are read as the step is made: none a dependency.
  }, [tl, strataAt, layoutFor, lastSnap]);
  // Fast's next step, built ahead while this one plays (3a §10): on landing, the next is taken in the same frame.
  const nextRef = useRef<{ at: number; layout: StrataLayout; step: Step } | null>(null);
  const step = useMemo<Step | null>(() => {
    const replaying = !!again && at != null && at > 0 && again.at === at && again.layout === layout;
    const nx = nextRef.current;
    if (!replaying && nx && nx.at === at && nx.layout === layout && stepFrom === at - 1) return nx.step;
    let was = shownRef.current;
    if (replaying && layout) { const s0 = strataAt(at! - 1); was = s0 ? { strata: s0, layout: layoutFor(s0) } : null; }
    return makeStep(was, tStrata, layout, at, stepFrom, replaying);
    // `shownRef` is the layout drawn before this one, and `nextRef` the step built ahead: read, not dependencies.
  }, [layout, tStrata, at, stepFrom, again, strataAt, layoutFor, makeStep]);

  useEffect(() => { if (layout && strata) shownRef.current = { layout, strata }; }, [layout, strata]);
  // A replay is for the snapshot it was asked in: gone once another is shown.
  useEffect(() => { setAgain(null); }, [at]);
  // Playing Fast, the next step built while this one runs — in a moment the page is idle, well inside its quarter
  // second — for `onLanded` to take on in the same frame.
  useEffect(() => {
    nextRef.current = null;
    if (!playing || pace !== 'fast' || queue != null || at == null || at >= lastSnap || !layout || !tStrata || !tl) return;
    const build = () => {
      const B = strataAt(at + 1);
      if (!B) return;
      const L1 = layoutFor(B), st = makeStep({ strata: tStrata, layout }, B, L1, at + 1, at, false);
      if (st) nextRef.current = { at: at + 1, layout: L1, step: st };
    };
    const w = window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };
    if (w.requestIdleCallback) { const id = w.requestIdleCallback(build, { timeout: 120 }); return () => w.cancelIdleCallback?.(id); }
    const id = window.setTimeout(build, 0);
    return () => window.clearTimeout(id);
  }, [playing, pace, queue, at, lastSnap, layout, tStrata, tl, strataAt, layoutFor, makeStep]);
  // On landing, Fast's next step at once — rendered synchronously, inside the frame the last one ended in, so the
  // next frame drawn is already on its way (3a §10: no frame between snapshots). Without one built, Play's own
  // timing takes over.
  const advanceRef = useRef(() => {});
  advanceRef.current = () => {
    const nx = nextRef.current;
    if (!nx || !playing || pace !== 'fast' || queue != null || at == null || nx.at !== at + 1 || nx.layout !== layoutFor(strataAt(at + 1)!)) return;
    flushSync(() => { setStepFrom(at); setAt(at + 1); });
  };
  // Go to a snapshot. The first time, the field is first drawn from the latest's people where it stands (no
  // one moves: the same people in the same columns), and the step taken from there.
  // A jump of several snapshots on (3a): each step between, quickly (CATCH_UP of a step's time), one after another
  // as each lands; back, a cross-fade straight there.
  const goTo = useCallback((to: number, play = false) => {
    if (!timeline || to < 0 || to > lastSnap) return;
    if (!tl) { timeline.onWant(); setGoal({ to, play }); return; }
    if (at == null) { setAt(lastSnap); setGoal({ to, play }); return; }
    setStepFrom(at);
    if (to > at + 1 && !prefersReducedMotion()) { setQueue(to); setAt(at + 1); } else { setQueue(null); setAt(to); }
    if (play) setPlaying(true);
  }, [timeline, tl, at, lastSnap]);
  // The timeline in, or the field drawn from the latest's people: on to the snapshot asked for.
  useEffect(() => {
    if (!goal || !tl) return;
    if (at == null) { setAt(lastSnap); return; }
    if (shownRef.current?.strata !== tStrata) return;
    setGoal(null);
    if (goal.to !== at) { setStepFrom(at); setAt(goal.to); }
    if (goal.play) setPlaying(true);
  }, [goal, tl, at, lastSnap, tStrata, layout]);
  // Play (3a): each step once the one before has landed and rested its pace's pause (at least PLAY_RESTART_MS
  // after starting over from the first), to the latest, then stop — held while the plot is out of sight. A change
  // of speed while it rests shortens the rest to the new pace's, never lengthens it.
  useEffect(() => {
    if (!playing || at == null || goal || queue != null || !onScreen || moving) return;
    if (landed?.at !== at) return;
    if (at >= lastSnap) { setPlaying(false); return; }
    const re = pacePlan(pace, mode, countdown).re, restart = restartRef.current ? PLAY_RESTART_MS : 0;
    const wait = Math.max(0, Math.min(landed.t + Math.max(landed.re, restart) - performance.now(), Math.max(re, restart)));
    const t = window.setTimeout(() => { restartRef.current = false; setStepFrom(at); setAt(at + 1); }, wait);
    // The status chip counts the rest down.
    if (wait > 0) { const t0 = performance.now(); setRest({ start: t0, end: t0 + wait, next: bareLabel(snaps[at + 1].label) }); }
    return () => { window.clearTimeout(t); setRest(null); };
  }, [playing, at, goal, lastSnap, queue, onScreen, moving, landed, pace, mode, countdown, snaps]);
  // The track's tick labels: "Nov 21", a snapshot taken twice in a month told apart by its own words ("TTC"). One
  // form at every width and while it plays (I13); where the track is short, every other one (app.css).
  const tickLabels = useMemo(() => snaps.map((sn, i) => {
    const bare = bareLabel(sn.label), m = bare.match(/^(\w{3})\w* (\d{4})$/);
    const prev = i > 0 ? bareLabel(snaps[i - 1].label) : null, own = sn.label.match(/\(([^)]*?)\)/)?.[1] ?? '';
    return m ? (prev === bare && own ? own.replace(/^(Pre|Post)-/, '') : `${m[1]} ${m[2].slice(2)}`) : bare;
  }), [snaps]);
  // Asked to play and not yet playing — the timeline loading, then the field drawn from the latest's people before
  // the first step. Loading says so, with a spinner in Play's icon: it read "Pause" all the while, over a graph
  // standing still, for as long as 15 MB took. The moment after, the field drawn and the first step not yet taken,
  // is said as playing (Pause): it read "Play 2021 → 2026" again between the two, and went blank while it loaded.
  const waiting = !!goal?.play;
  const loadingTl = waiting && !tl && timeline?.data === 'loading';
  const playLabel = loadingTl ? 'Loading timeline…' : playing || waiting ? 'Pause' : at != null && at < lastSnap ? (paused ? 'Resume' : 'Play from here') : snaps.length > 1 ? `Play ${bareLabel(snaps[0].label).slice(-4)} → ${bareLabel(snaps[lastSnap].label).slice(-4)}` : 'Play';
  const onPlay = () => {
    if (waiting) { setGoal(null); return; }
    if (playing) { setPlaying(false); setPaused(true); return; }
    setPaused(false);
    // At the latest (or not yet started), from the first again.
    if (at == null || at >= lastSnap) { restartRef.current = true; goTo(0, true); return; }
    setPlaying(true);
  };
  // What the field draws for them: their square in the snapshot shown, their pay there, and — carried by a
  // step from a neighbouring snapshot — their pay there, which the label counts from and gives the change since.
  const followProp = useMemo<Follow | null>(() => {
    if (!follow || !followSpot) return null;
    const pay = tStrata ? (followSpot.field === 'main' ? tStrata.mainPay[followSpot.index] : tStrata.pilePay![followSpot.index]) : follow.pay;
    let from: number | null = null;
    if (tl && at != null && stepFrom != null && Math.abs(stepFrom - at) === 1 && followId != null) {
      const p = tl.at[stepFrom];
      for (let r = 0; r < p.id.length; r++) if (p.id[r] === followId) { from = p.pay[r]; break; }
    }
    return { ...followSpot, name: follow.name, pay, from };
  }, [follow, followSpot, tStrata, tl, at, stepFrom, followId]);
  const fieldRef = useRef<StrataFieldHandle>(null);
  const atRef = useRef(at);
  atRef.current = at;
  const onMoving = useCallback((m: boolean) => setMoving(m), []);
  const onLanded = useCallback((moved: boolean) => {
    setSwitching(false);
    setJump(false);
    const a = atRef.current;
    setLanded((l) => (!moved && l?.at === a ? l : { at: a, t: performance.now(), re: pacePlan(paceRef.current, modeRef.current, countdownRef.current).re }));
    if (moved) advanceRef.current();
  }, []);
  useEffect(() => {
    if (queue == null || at == null) return;
    if (at >= queue) { setQueue(null); return; }
    if (landed?.at !== at || moving) return;
    setStepFrom(at);
    setAt(at + 1);
  }, [queue, at, landed, moving]);
  // The track's fill (3a §10): to the snapshot shown, over each step's own motion — steady through Fast's flow,
  // eased for a staged move, the cross-fade's length back.
  const fillRef = useRef<HTMLDivElement>(null);
  const fillWas = useRef<number | null>(null);
  const fillAt = at ?? lastSnap;
  useLayoutEffect(() => {
    const el = fillRef.current;
    if (!el || lastSnap < 1) return;
    const to = fillAt / lastSnap, from = fillWas.current;
    fillWas.current = to;
    // Fast's play draws it frame by frame, below.
    if (step?.flow && playingRef.current && !prefersReducedMotion()) return;
    el.style.transform = `scaleX(${to})`;
    if (from == null || from === to || !step || prefersReducedMotion()) return;
    el.getAnimations().forEach((a) => a.cancel());
    fillAnim.current = el.animate([{ transform: `scaleX(${from})` }, { transform: `scaleX(${to})` }],
      { duration: step.fade ? FADE_MS : step.plan.mv, easing: step.flow ? 'linear' : MOTION.ease });
    // Only a new snapshot moves it; the step is the one that brought it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fillAt, lastSnap]);
  // On the field's own clock: a flow step's runs on from the last one's end, a little before it was drawn here.
  const fillAnim = useRef<Animation | null>(null);
  useEffect(() => {
    const a = fillAnim.current;
    if (phase?.phase === 'move' && step?.flow) flowClock.current = { from: (atRef.current ?? lastSnap) - 1, start: phase.start, ms: phase.end - phase.start };
    if (phase?.phase !== 'move' || !a || a.playState !== 'running') return;
    a.currentTime = Math.max(0, performance.now() - phase.start);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);
  // Playing Fast, the fill runs at the flow's own steady pace, frame by frame from the step's clock — on past its
  // end, as the next step's clock starts where the last one's ends, never past the snapshot after.
  const flowClock = useRef<{ from: number; start: number; ms: number } | null>(null);
  useEffect(() => {
    const el = fillRef.current;
    if (!el || !playing || pace !== 'fast' || lastSnap < 1 || prefersReducedMotion()) return;
    let id = 0;
    const go = () => {
      const f = flowClock.current;
      if (f) {
        const cap = Math.min(lastSnap, (atRef.current ?? lastSnap) + 1);
        el.style.transform = `scaleX(${Math.min(cap, Math.max(0, f.from + (performance.now() - f.start) / f.ms)) / lastSnap})`;
      }
      id = requestAnimationFrame(go);
    };
    id = requestAnimationFrame(go);
    return () => {
      cancelAnimationFrame(id);
      // Stopped part way through a step: the rest of the way with it.
      const f = flowClock.current;
      flowClock.current = null;
      const was = new DOMMatrix(getComputedStyle(el).transform).a, to = (atRef.current ?? lastSnap) / lastSnap;
      el.style.transform = `scaleX(${to})`;
      const left = f ? f.start + f.ms - performance.now() : 0;
      if (left > 0 && was !== to) el.animate([{ transform: `scaleX(${was})` }, { transform: `scaleX(${to})` }], { duration: left, easing: 'linear' });
    };
  }, [playing, pace, lastSnap]);
  // The status chip (3a §11): what the graph is doing, from the step, its phase, Play's rest and the pace.
  const fadeStart = useMemo(() => (step?.fade ? performance.now() : 0), [step]);
  const fadeInfo = useMemo(
    () => (step?.fade && moving && at != null && snaps[at] ? { to: bareLabel(snaps[at].label), start: fadeStart, end: fadeStart + FADE_MS, ahead: stepFrom != null && at > stepFrom } : null),
    [step, moving, at, snaps, fadeStart, stepFrom],
  );
  const chipInput: Omit<ChipInput, 'now'> | null = snaps.length > 1 ? {
    playing, paused, fast: pace === 'fast', fastMs: FAST_MS, phase,
    step: step && stepFrom != null && at != null && snaps[stepFrom] && snaps[at] ? { from: bareLabel(snaps[stepFrom].label), to: bareLabel(snaps[at].label), quick: !!step.quick } : null,
    fade: fadeInfo, switching, rest, sortBy: sortWords,
    plan: pacePlan(pace, mode, countdown), stepsLeft: lastSnap - (at ?? lastSnap), last: bareLabel(snaps[lastSnap].label),
    progress: { from: Math.max(0, (at ?? lastSnap) - 1) / lastSnap, to: (at ?? lastSnap) / lastSnap },
  } : null;
  // On a phone the chip takes Play's row while something is under way, Play down to its icon; at rest, Play's words.
  const chipActive = !!chipInput && (playing || phase != null || rest != null || fadeInfo != null || switching);
  // On a wide screen the chip has a place of its own at the track's end, shown while something is under way or held
  // at Pause. At rest it said "Sorted by type, then salary", which the hint says over the plot; in its place now, the
  // reason to press Play.
  const chipShown = chipActive || (!!chipInput && paused);
  // What a raises-and-cuts step's colours mean, in the legend: while it moves and holds, and all through Fast's play.
  const changeShown = mode === 'change' && !!step?.counts && !step.fade && (phase?.phase === 'move' || phase?.phase === 'hold' || (pace === 'fast' && playing));
  const changePace = (p: Pace) => { setPace(p); setSkipHold((k) => k + 1); };
  // A change of mode plays the last step again in it (3a).
  const changeMode = (md: StepMode) => {
    setMode(md);
    modeRef.current = md;
    if (layout && at != null && at > 0 && tl) { setStepFrom(at - 1); setAgain({ at, layout }); }
  };

  // What a filter lights: how many, their median, against campus — the group's own, a type's, or both.
  const filterStats = useMemo(() => {
    if (!strata || !dim) return null;
    if (solo != null && !lit) {
      const c = cats?.find((x) => x.kind === solo);
      return { name: strata.names[solo], count: c?.n ?? 0, median: c?.median ?? null, ink: kindInks[solo] };
    }
    if (lit && solo == null) return { name: group!.name, count: lit.count, median: lit.median, ink: 'var(--strata-match)' };
    // Both: those lit by each, at their column's pay.
    const pays: number[] = [];
    for (let i = 0; i < dim.main.length; i++) if (!dim.main[i]) pays.push(strata.pay[i]);
    let over = 0;
    for (let j = 0; j < dim.pile.length; j++) if (!dim.pile[j]) over++;
    pays.sort((a, b) => a - b);
    const all = pays.length + over;
    const mid = all ? (all % 2 ? (all - 1) / 2 : all / 2) : -1;
    const med = mid < 0 ? null : mid < pays.length ? pays[mid] : cap;
    return { name: `${group!.name} · ${strata.names[solo!]}`, count: all, median: med, ink: 'var(--strata-match)' };
  }, [strata, dim, solo, lit, group, cats, kindInks, cap]);

  // Whose a square is: the page's names for the latest drawn from the counts; in a snapshot drawn from people,
  // that snapshot's names, its pay, the pay in the snapshot before, and the rank among its people.
  const wantNames = timeline?.onWantNames;
  const prevPay = useMemo(() => {
    if (!tl || at == null || at === 0) return null;
    const p = tl.at[at - 1], out = new Float64Array(tl.keys.length);
    for (let r = 0; r < p.id.length; r++) out[p.id[r]] = p.pay[r];
    return out;
  }, [tl, at]);
  const desc = useMemo(() => (tl && at != null ? Float64Array.from(tl.at[at].pay).sort().reverse() : null), [tl, at]);
  const namesHere = timeline?.names && at != null && timeline.names.snap === at ? timeline.names.who : null;
  const whoIs: WhoIs | 'loading' | null = useMemo(() => {
    if (!tStrata || !tl || at == null || whoIsBase == null) return whoIsBase;
    if (!namesHere || !desc) return 'loading';
    return (field, index) => {
      const id = field === 'main' ? tStrata.mainId[index] : tStrata.pileId[index];
      const key = id != null ? tl.keys[id] : undefined;
      const n = key ? namesHere.get(key) : undefined;
      if (!key || !n) return null;
      const pay = field === 'main' ? tStrata.mainPay[index] : tStrata.pilePay![index];
      return {
        key, name: n.name, title: n.title, school: n.school, department: n.department ?? null, pay,
        prev: prevPay ? (prevPay[id] > 0 ? prevPay[id] : null) : undefined, prevLabel: at > 0 ? snaps[at - 1].label : undefined,
        ...standingIn(desc, pay), total: desc.length,
      };
    };
  }, [tStrata, tl, at, whoIsBase, namesHere, desc, prevPay, snaps]);
  useEffect(() => { if (at != null && whoIsBase != null) wantNames?.(at); }, [at, whoIsBase, wantNames]);

  // The lens: where it is wanted, the pointer (which picks the square), whether a finger left it pinned.
  const [lensAt, setLensAt] = useState<{ x: number; y: number } | null>(null);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  // Under a finger the lens is drawn above it, magnifying what is under its tip.
  const [lensFrom, setLensFrom] = useState<{ x: number; y: number } | null>(null);
  const [pinned, setPinned] = useState(false);
  const [pick, setPick] = useState<LensHit | null>(null);
  const holdRef = useRef<{ id: number; x: number; y: number; timer: number } | null>(null);
  const heldRef = useRef(false);
  const pressRef = useRef<{ x: number; y: number } | null>(null);
  const dismissedRef = useRef<number | null>(null);
  const R = phone ? LENS_R.phone : LENS_R.wide;
  // The names are asked for the first time the lens is up.
  const wantWhoRef = useRef(onWantWho);
  wantWhoRef.current = onWantWho;
  useEffect(() => { if (lensAt) wantWhoRef.current?.(); }, [lensAt]);
  // The point the loupe magnifies: under the pointer, wherever the loupe itself is drawn (kept inside the plot,
  // lifted above a finger).
  const aim = lensFrom ?? lensAt;
  const lensCol = aim && layout && !tail && layout.view === 'hist' ? Math.max(0, Math.min(COLS - 1, Math.floor(aim.x / layout.colW))) : null;
  // In the floors, the floor under the lens: the one whose band (and half the gap round it) holds its height.
  const floorAt = (y: number) => {
    const fl = layout?.floors;
    if (!fl) return null;
    let best = 0, d = Infinity;
    fl.forEach((f, k) => { const dd = y > f.base ? y - f.base : y < f.base - f.h ? f.base - f.h - y : 0; if (dd < d) { d = dd; best = k; } });
    return best;
  };
  const lensFloor = aim ? floorAt(aim.y) : null;
  // The pile is a button: over it, no lens but a word on what a click does; unrolled, the squeezed graph is the
  // way to fold it back. Where the pointer is over either, for that word.
  const [overPile, setOverPile] = useState(false);
  const [overFold, setOverFold] = useState<{ x: number; y: number } | null>(null);
  const pileTop = useMemo(() => {
    if (!layout || layout.tail || !layout.pileW) return null;
    let t = layout.base;
    for (let j = 0; j < layout.py.length; j++) t = Math.min(t, layout.py[j]);
    return t;
  }, [layout]);
  const onPile = (at: { x: number; y: number }) => canUnroll && pileTop != null && !!layout && layout.view === 'hist' && at.x >= layout.pileLeft - 6 && at.y >= pileTop - 12;
  const onSqueezed = (at: { x: number; y: number }) => !!tail && at.x < tail.capX + 3;
  // The tail's people by pay, for the keyboard to walk.
  const tailOrder = useMemo(() => {
    const pays = strata?.pilePay;
    if (!pays) return [];
    return Array.from(pays.keys()).sort((a, b) => pays[a] - pays[b] || a - b);
  }, [strata]);
  const tailRankRef = useRef<number | null>(null);

  // The search's people: marked, named, and opened from their square.
  const foundMain = useMemo(() => found.filter((f) => f.spot.field === 'main'), [found]);
  // Unrolled, the squeezed graph's people are a sliver: only the tail's are marked.
  const marks = useMemo(() => ({ main: tail ? [] : foundMain.map((f) => f.spot.index), pile: found.filter((f) => f.spot.field === 'pile').map((f) => f.spot.index) }), [found, foundMain, tail]);
  const bigFound = activeKey ? found.find((f) => f.person_key === activeKey) ?? null : null;
  const big = bigFound ? bigFound.spot : null;
  const layoutRef = useRef<typeof layout>(null);
  layoutRef.current = layout;
  const openAt = useCallback((person: { key: string; name: string; title: string | null; school: string | null; pay: number | null }, spot: Spot) => {
    const L = layoutRef.current;
    const X = L && (spot.field === 'main' ? L.mx : L.px), Y = L && (spot.field === 'main' ? L.my : L.py);
    const at = L && X && Y && spot.index < X.length ? { x: X[spot.index] + L.grid.sq / 2, y: Y[spot.index] + L.grid.sq / 2, s: L.grid.sq } : null;
    const box = plotRef.current?.getBoundingClientRect();
    if (!reveal || !at || !box) return false;
    reveal({ person, from: { x: box.left + at.x, y: box.top + at.y, r: Math.max(4, at.s) } });
    return true;
  }, [reveal]);
  useEffect(() => {
    if (!openRef) return;
    openRef.current = (key) => {
      const f = found.find((p) => p.person_key === key);
      return !!f && openAt({ key: f.person_key, name: f.name, title: f.title, school: f.school, pay: f.pay }, f.spot);
    };
    return () => { openRef.current = null; };
  }, [openRef, found, openAt]);

  // Where each found person's square is, once the squares are at rest: from the layout itself, which the
  // field is drawn from (a field just mounted, going full page, has no handle yet to ask).
  const foundAt = useMemo(() => {
    const out = new Map<string, { x: number; y: number }>();
    if (!layout || moving) return out;
    for (const f of found) {
      const X = f.spot.field === 'main' ? layout.mx : layout.px, Y = f.spot.field === 'main' ? layout.my : layout.py;
      if (f.spot.index < X.length) out.set(f.person_key, { x: X[f.spot.index] + layout.grid.sq / 2, y: Y[f.spot.index] + layout.grid.sq / 2 });
    }
    return out;
    // `moving` holds the names back until the squares have arrived.
  }, [found, layout, moving]);
  const foundLabels = useMemo(() => {
    if (!layout || layout.tail || !foundMain.length) return [];
    // Magnified, only those in the window are named.
    const spots = foundMain.map((f) => ({ f, at: foundAt.get(f.person_key) }))
      .filter((s): s is { f: FoundPerson; at: { x: number; y: number } } => !!s.at && s.at.x >= 0 && s.at.x <= plotW).sort((a, b) => a.at.x - b.at.x);
    if (!spots.length) return [];
    const placed = placeNearLabels(
      spots.map((s, i) => ({
        id: i, x: s.at.x, y: s.at.y, r: 6,
        width: Math.ceil(Math.min(FOUND_LABEL.maxW, measureText(s.f.name, FOUND_LABEL.font) * 1.08 + FOUND_LABEL.pad)),
        priority: s.f.person_key === activeKey ? 1 : 0,
      })),
      layout.floorX ? { left: layout.floorX.left, right: layout.floorX.right, top: 0, bottom: layout.base - 2 }
        : layout.view === 'magnify' ? { left: 0, right: plotW, top: STRIP_BAND, bottom: layout.base - 2 } : { left: 0, right: layout.mainW, top: PIN_BAND, bottom: layout.base - 2 },
      { height: FOUND_LABEL.h, levels: phone ? 4 : 7 },
    );
    return placed.map((l) => {
      const s = spots[l.id];
      const left = Math.round(l.box.left), top = Math.round(l.box.top), w = Math.round(l.box.right - l.box.left);
      const end = { x: l.anchor.x + left - l.box.left, y: l.anchor.y + top - l.box.top };
      const d = Math.hypot(end.x - s.at.x, end.y - s.at.y) || 1;
      return { key: s.f.person_key, name: s.f.name, active: s.f.person_key === activeKey, cx: left + w / 2, w, top, from: { x: s.at.x + ((end.x - s.at.x) / d) * 7, y: s.at.y + ((end.y - s.at.y) / d) * 7 }, to: end };
    });
  }, [layout, foundMain, foundAt, activeKey, phone, plotW]);

  // The percentile pins over the skyline, each a line up from its column to a label placed clear of the others.
  const pins = useMemo(() => {
    if (!strata || !layout || layout.tail) return [];
    const list: { key: string; v: number; text: string; strong?: boolean; filter?: boolean; ink?: string; change?: { text: string; up: boolean } }[] = [];
    // The median, and how it moved since the snapshot before (3a): "+$1,631 since Mar 2026".
    const moved = median != null && prevMedian != null && prevLabel ? median - prevMedian : null;
    if (median != null) {
      list.push({
        key: 'median', v: median, text: `Median ${usd(median)}`, strong: true,
        change: moved != null ? { text: `${moved >= 0 ? '+' : '−'}${usd(Math.abs(moved))} since ${bareLabel(prevLabel!)}`, up: moved >= 0 } : undefined,
      });
    }
    // Named in full where there is room: "P25" is a statistician's shorthand on a page written for everyone
    // else. A phone keeps it — three crowd at 375px, and a wrapped label is worse than a terse one.
    // A group's median next (I10): it is what the reader asked to see, so it is placed before the quartiles, and
    // where the three rows run out it is a quartile's label that goes, never one over another.
    if (filterStats?.median != null && filterStats.count > 0 && (cap == null || filterStats.median < cap)) {
      list.push({ key: 'filter', v: filterStats.median, text: `${filterStats.name} median ${fmtK(filterStats.median)}`, filter: true, ink: filterStats.ink });
    }
    if (p25 != null) list.push({ key: 'p25', v: p25, text: `${phone ? 'P25' : '25th percentile'} ${fmtK(p25)}` });
    if (p75 != null) list.push({ key: 'p75', v: p75, text: `${phone ? 'P75' : '75th percentile'} ${fmtK(p75)}` });
    const boxes = list.map((p) => ({ x: payX(layout, p.v), w: Math.ceil(measureText(p.text, PIN_FONT) * (p.strong ? 1.1 : 1.06) + (p.change ? measureText(` ${p.change.text}`, 12) * 1.06 : 0)) }));
    const rows = placePins(boxes, layout.mainW, PIN_ROWS);
    return list.map((p, i) => {
      const x = boxes[i].x;
      const top = Math.max(0, rows[i].row) * PIN_ROW + 2;
      const colTop = colTopY(strata, layout, Math.floor(p.v / COL_DOLLARS));
      return { ...p, x, left: rows[i].left, top, w: boxes[i].w, unlabelled: rows[i].row < 0, y1: top + PIN_ROW - 2, y2: Math.max(top + PIN_ROW, colTop - 4) };
    });
  }, [strata, layout, median, prevMedian, prevLabel, p25, p75, filterStats, cap, phone]);

  // The pile's label at the axis's right end, which is also the way to unroll it and fold it back.
  const over = strata?.pileKind.length ?? 0;
  const pileLabel = tail ? `${fmtTail(tail.top)} · fold back` : `${num(over)} at ${fmtK(cap ?? 250_000)}+`;
  // The count scale (the histogram's): a few faint lines behind the columns, each at a round number of people. The
  // columns had none — how many people one holds could be read only by pointing at it — and the scale is the same
  // in every snapshot (`peak`), so the lines stand still as the timeline plays.
  const scaleLines = useMemo(() => {
    if (!layout || layout.view !== 'hist') return [];
    const each = layout.grid.rowPitch / layout.grid.per;
    const step = SCALE_STEPS.find((st) => st * each >= SCALE_MIN_GAP) ?? SCALE_STEPS[SCALE_STEPS.length - 1];
    const lines: { n: number; y: number }[] = [];
    for (let k = step; k <= layout.peak; k += step) lines.push({ n: k, y: Math.round(layout.base - colHeight(k, layout.grid)) + 0.5 });
    return lines;
  }, [layout]);
  // A pay's place on the axis: on the plot, or unrolled, on the axis run out to the top salary.
  const xOf = useCallback((v: number) => (layout?.tail ? v * layout.tail.scale : layout ? payX(layout, v) : 0), [layout]);
  // The salary axis: round pays every $25k (coarser where they would crowd), short of the pile; unrolled, round
  // pays out to the top salary, as many as fit.
  const ticks = useMemo(() => {
    if (!layout) return [];
    const room = layout.pileW > 0 || layout.tail ? measureText(pileLabel, 13) * 1.06 : 0;
    const out: number[] = [];
    const fits = (v: number) => xOf(v) + measureText(fmtTail(v), 13) * 0.53 + 10 <= plotW - room;
    if (layout.tail) {
      const step = [250_000, 500_000, 1_000_000, 2_000_000].find((s) => s * layout.tail!.scale >= AXIS_LABEL_W * 1.3) ?? 2_000_000;
      for (let v = step; v <= layout.tail.top; v += step) if (fits(v)) out.push(v);
      return out;
    }
    const step = TICK_STEPS.find((s) => (s / COL_DOLLARS) * layout.colW >= AXIS_LABEL_W) ?? TICK_STEPS[TICK_STEPS.length - 1];
    for (let v = 0; v < 250_000; v += step) if (fits(v)) out.push(v);
    return out;
  }, [layout, plotW, pileLabel, xOf]);

  // The lens's readout: the pay under it, how many are paid within ±$5k, and where that stands. Unrolled, the
  // pay under it on the long axis, how many of the tail are within ±$25k, and what share of everyone is paid that
  // or more.
  const topShare = (n: number) => { const p = (n / Math.max(1, total)) * 100; return p >= 0.1 ? `${p.toFixed(1)}%` : 'under 0.1%'; };
  const pileWord = `${num(over)} at ${fmtK(cap ?? 250_000)} or more · the top ${topShare(over)} · ${canHover ? 'click' : 'tap'} to see each at their own pay`;
  // A line under the graph (3a): what it shows and how to use it, by view — said for a mouse or a finger.
  // On a phone, one line of it: what a finger does. It ran to two or three there, over a plot that began two thirds
  // of the way down the first screen.
  // Where the histogram draws squares (a gap between them: a 2x screen with the room), it says what one is, which
  // the page's lead no longer does: on a phone and a 1x screen a person is under a pixel wide, in solid bars.
  const squares = !!layout && layout.view === 'hist' && layout.grid.gap > 0;
  const hintView = layout?.view ?? view;
  const hint = phone
    ? tail ? 'Tap the graph to fold them back.'
      : hintView === 'magnify' ? 'Drag to pan; tap anyone to see who they are.'
        : hintView === 'floors' ? 'Each floor is a $10k band. Tap to look closer.'
          : 'Tap to magnify; hold to look closer.'
    : tail
      ? `${num(over)} people at ${fmtK(cap ?? 250_000)} or more, each at their own pay. ${canHover ? 'Click the graph or press Esc' : 'Tap the graph'} to fold them back.`
      : hintView === 'magnify'
        ? `A $30k window, magnified. Drag to pan; ${canHover ? 'point at' : 'tap'} anyone to see who they are.`
        : hintView === 'floors'
          ? `Each floor is a $10k band, sorted by ${sortWords} from the bottom row up. ${canHover ? 'Point' : 'Tap'} to look closer.`
          : `${squares ? 'Each square is one person. ' : ''}Sorted by ${sortWords} within each $5k column. ${canHover ? 'Point to look closer; click to magnify.' : 'Hold a finger still to look closer; tap to magnify.'}`;
  const readout = useMemo(() => {
    // Magnified there is no glass to read: the columns are labelled under the plot, and counted over each.
    if (!strata || !layout || !lensAt || layout.view === 'magnify') return null;
    if (layout.tail && strata.pilePay) {
      const pay = Math.max(0, (lensFrom ?? lensAt).x / layout.tail.scale);
      let near = 0, above = 0;
      for (const v of strata.pilePay) { if (Math.abs(v - pay) <= TAIL_READ) near++; if (v >= pay) above++; }
      return `${fmtTail(pay)} · ${num(near)} ${near === 1 ? 'person' : 'people'} within ±${fmtK(TAIL_READ)} · ${above ? `${topShare(above)} of everyone is paid this or more` : 'no one is paid more'}`;
    }
    // In the floors: the floor under it, its people, and where it stands.
    if (layout.floors && lensFloor != null) {
      const f = lensFloor, fl = layout.floors;
      let below = 0;
      for (let k = 0; k < f; k++) below += fl[k].n;
      let lit = 0;
      if (dim) {
        for (let i = 0; i < strata.col.length; i++) if (!dim.main[i] && floorOf(strata.pay[i]) === f) lit++;
        if (f === FLOORS - 1) for (let j = 0; j < strata.pileKind.length; j++) if (!dim.pile[j]) lit++;
      }
      const pct = Math.min(99, Math.max(1, Math.round(((below + fl[f].n / 2) / Math.max(1, total)) * 100)));
      return `${floorLabel(f)} · ${num(fl[f].n)} ${fl[f].n === 1 ? 'person' : 'people'} · ${pct}% paid less${dim ? ` · ${num(lit)} in the filter` : ''}`;
    }
    // The column under it, its own people, and where it stands — as a floor's reads. It named one $5k column and
    // counted three (its neighbours either side with it): "$75k–$80k · 3,617 people within ±$5k", over a column of
    // 1,388.
    const c = lensCol ?? 0, own = strata.colCount[c] ?? 0;
    let lit = 0;
    if (dim) for (let i = 0; i < strata.col.length; i++) if (!dim.main[i] && strata.col[i] === c) lit++;
    const pct = Math.min(99, Math.max(1, Math.round(shareAt(strata.colCount, c, total) * 100)));
    return `${fmtK(c * COL_DOLLARS)}–${fmtK((c + 1) * COL_DOLLARS)} · ${num(own)} ${own === 1 ? 'person' : 'people'} · ${pct}% paid less${dim ? ` · ${num(lit)} in the filter` : ''}`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strata, layout, lensAt, lensFrom, lensCol, lensFloor, dim, total]);

  // Who the square under the lens is: from the names, once they are in — and for one of the search's people,
  // from the search itself, so a mark names and opens its person before the names have loaded.
  const foundPick = pick ? found.find((f) => f.spot.field === pick.field && f.spot.index === pick.index) ?? null : null;
  const who: DotWho | null = (pick && typeof whoIs === 'function' ? whoIs(pick.field, pick.index) : null)
    ?? (foundPick ? { key: foundPick.person_key, name: foundPick.name, title: foundPick.title, school: foundPick.school, pay: foundPick.pay } : null);

  // The person's pay in every snapshot (3a's sparkline), once the timeline is in: their number's row in each.
  const curSnap = at ?? lastSnap;
  const whoKey = who?.key ?? null;
  const series = useMemo(() => {
    const id = whoKey != null && keyId ? keyId.get(whoKey) : undefined;
    if (!tl || id == null) return null;
    return tl.at.map((p) => {
      let lo = 0, hi = p.id.length - 1;
      while (lo <= hi) { const mid = (lo + hi) >> 1; if (p.id[mid] < id) lo = mid + 1; else if (p.id[mid] > id) hi = mid - 1; else return p.pay[mid]; }
      return null;
    });
  }, [tl, keyId, whoKey]);
  // How their pay moved since the snapshot before (3a): by how much, or that they joined, or no change.
  const moved = (() => {
    if (!who || who.pay == null) return null;
    const prevLabel = curSnap > 0 ? bareLabel(snaps[curSnap - 1]?.label ?? '') : '';
    if (series && curSnap === 0) return { text: 'First snapshot', tone: 'flat' };
    const prev = series ? series[curSnap - 1] : who.prev;
    if (prev === undefined || !prevLabel) return null;
    if (prev == null) return { text: `Joined since ${prevLabel}`, tone: 'new' };
    const d = who.pay - prev;
    if (Math.abs(d) < 1) return { text: `No change since ${prevLabel}`, tone: 'flat' };
    return { text: `${d > 0 ? '+' : '−'}${usd(Math.abs(d))} since ${prevLabel}`, tone: d > 0 ? 'up' : 'down' };
  })();
  // The card's history wants the timeline: asked for the first time the loupe is up.
  const wantTimeline = timeline?.onWant;
  useEffect(() => { if (lensAt && !tl) wantTimeline?.(); }, [lensAt, tl, wantTimeline]);

  // ── Pointer, finger and keyboard ──
  const local = (e: { clientX: number; clientY: number }) => {
    const b = plotRef.current!.getBoundingClientRect();
    return { x: e.clientX - b.left, y: e.clientY - b.top };
  };
  const clearHold = () => { if (holdRef.current) { window.clearTimeout(holdRef.current.timer); holdRef.current = null; } };
  const dismissSearch = (e: ReactPointerEvent<HTMLElement>) => {
    if (!searchOpenRef?.current) return false;
    dismissedRef.current = e.pointerId;
    (document.activeElement as HTMLElement | null)?.blur();
    return true;
  };
  const putAway = () => { setLensAt(null); setPointer(null); setLensFrom(null); };
  // The loupe whole inside the plot (3a §13), above its baseline: at an edge it stops short, still magnifying the
  // point it was asked to (`from`, or where it was wanted) at its centre — which is then the pointer it reads the
  // square under. Magnified, there is no loupe: the point is the pointer's own.
  const showLens = (at: { x: number; y: number }, from: { x: number; y: number } | null = null) => {
    const r = R + LENS_MARGIN, bottom = (layout?.base ?? H) - r;
    const inside = layout?.view === 'magnify' ? at : { x: Math.max(r, Math.min(plotW - r, at.x)), y: Math.max(r, Math.min(bottom, at.y)) };
    setLensAt(inside);
    setLensFrom(from ?? (inside.x !== at.x || inside.y !== at.y ? at : null));
    setPointer(inside);
  };
  // Unroll the pile, or fold it back: whatever the lens showed is put away while everyone moves.
  const unroll = () => {
    if (!canUnroll) return;
    setUnrolled(true);
    setOverPile(false);
    setPinned(false);
    putAway();
    tailRankRef.current = null;
  };
  const fold = () => {
    setUnrolled(false);
    setOverFold(null);
    setPinned(false);
    putAway();
  };
  // Another view: the lens put away and the pile folded back while everyone moves to it.
  const switchView = (v: StrataView) => {
    if (v === view) return;
    setUnrolled(false);
    setOverPile(false);
    setOverFold(null);
    setPinned(false);
    putAway();
    setView(v);
  };
  // Magnify (3a): the window centred on a pay's column, and in.
  const magnifyAt = (pay: number) => { setMagLeft(magLeftFor(pay)); switchView('magnify'); };
  const panTo = (left: number) => setMagLeft(Math.max(0, Math.min(MAG_LEFT_MAX, left)));

  // ── Play, asked for ──
  // The timeline's people are 15 MB the landing page is built not to need (the database and the data): they load
  // when Play is pressed, or a moment ahead of that, Play pointed at with a mouse and held there — as they do the
  // first time the loupe is up, for the card's history (above). Not as the page opens, and not on focus, which Tab
  // passes through on its way elsewhere; a finger's touch is already the press.
  const pointTimer = useRef(0);
  const asked = !!tl || timeline?.data != null;
  const onPlayPoint = (e: ReactPointerEvent) => {
    if (e.pointerType !== 'mouse' || asked) return;
    window.clearTimeout(pointTimer.current);
    pointTimer.current = window.setTimeout(() => wantTimeline?.(), PLAY_POINT_MS);
  };
  const offPlayPoint = () => window.clearTimeout(pointTimer.current);
  useEffect(() => () => window.clearTimeout(pointTimer.current), []);
  // Skip: straight on to the latest, by the cross-fade that goes back to an earlier snapshot — not the quick steps a
  // jump along the track takes, which from the first snapshot are ten of them.
  const latestLabel = snaps.length ? bareLabel(snaps[lastSnap].label) : '';
  const canSkip = at != null && at < lastSnap;
  const onSkip = (e: ReactMouseEvent<HTMLElement>) => {
    if (!canSkip) return;
    setPlaying(false);
    setPaused(false);
    setQueue(null);
    setJump(true);
    setStepFrom(at);
    setAt(lastSnap);
    // Skip is disabled from here (the latest is where it goes), and a disabled button drops the focus it held to
    // the top of the page: to Play beside it instead.
    if (document.activeElement === e.currentTarget) e.currentTarget.parentElement?.querySelector<HTMLElement>('.strata-play')?.focus({ preventScroll: true });
  };
  // Not the latest, and said so: the page's heading and every figure under the graph are the latest's, and a graph
  // left at Nov 2021 read as today's. In the toolbar, where the hint is, in every view; and over the histogram — while
  // it shows an earlier snapshot or the timeline plays — the snapshot's own name, large. Only there: the floors
  // reach the plot's every corner, and magnified its top is the strip's. And only where the plot is wide enough to
  // leave its corner free: on a phone the median's label runs to the right edge, under it.
  const earlier = at != null && at < lastSnap;
  const whenShown = at != null && !!snaps[at] && (earlier || playing) && (layout?.view ?? view) === 'hist' && plotW >= WHEN_MIN_W;
  const foldRef = useRef(fold);
  foldRef.current = fold;
  // Escape folds it back — before anything else Escape does (full page's own, say).
  useEffect(() => {
    if (!unrolled) return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault();
      e.stopPropagation();
      foldRef.current();
    };
    document.addEventListener('keydown', esc, true);
    return () => document.removeEventListener('keydown', esc, true);
  }, [unrolled]);
  // Magnified, Escape lets go of whoever is followed, then zooms back out — before the page's own Escape (full page's),
  // but never out of a field being typed in.
  const escMagRef = useRef(() => {});
  escMagRef.current = () => { if (follow) setFollow(null); else switchView('hist'); };
  useEffect(() => {
    if (view !== 'magnify') return;
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented || (e.target as HTMLElement | null)?.closest?.('input, textarea, [role="listbox"]')) return;
      e.preventDefault();
      e.stopPropagation();
      escMagRef.current();
    };
    document.addEventListener('keydown', esc, true);
    return () => document.removeEventListener('keydown', esc, true);
  }, [view]);
  // Magnified, a press and a drag pans the window: from where it was, by the pointer's way along the axis.
  const panRef = useRef<{ id: number; x: number; left: number; moved: boolean } | null>(null);
  const [panning, setPanning] = useState(false);
  const payAt = (x: number) => (layout ? ((x + layout.ox) / layout.colW) * COL_DOLLARS : 0);
  const markNear = (at: { x: number; y: number }) => [...foundAt.values()].some((p) => Math.hypot(p.x - at.x, p.y - at.y) < 14);
  const onMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const at = local(e);
    const pan = panRef.current;
    if (pan && pan.id === e.pointerId && layout?.view === 'magnify') {
      const dx = e.clientX - pan.x;
      if (!pan.moved && Math.abs(dx) > 4) { pan.moved = true; setPanning(true); putAway(); pressRef.current = null; clearHold(); }
      if (pan.moved) { panTo(pan.left - (dx / layout.colW) * COL_DOLLARS); return; }
    }
    if (e.pointerType === 'mouse') {
      if (pressRef.current && Math.hypot(e.clientX - pressRef.current.x, e.clientY - pressRef.current.y) > 6) pressRef.current = null;
      const pile = onPile(at), squeezed = onSqueezed(at);
      setOverPile(pile);
      setOverFold(squeezed ? at : null);
      if (pile || squeezed) { putAway(); return; }
      showLens(at);
      return;
    }
    if (heldRef.current) {
      showLens({ x: at.x, y: at.y - (R + HOLD_LIFT) }, at);
      return;
    }
    const hold = holdRef.current;
    if (hold && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > 10) clearHold();
  };
  const onDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dismissSearch(e)) return;
    if (layout?.view === 'magnify' && (e.pointerType !== 'mouse' || e.button === 0)) {
      panRef.current = { id: e.pointerId, x: e.clientX, left: magLeft, moved: false };
      try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* gone */ }
    }
    if (e.pointerType === 'mouse') { if (e.button === 0) pressRef.current = { x: e.clientX, y: e.clientY }; return; }
    if (layout?.view === 'magnify') return;
    clearHold();
    const at = local(e);
    holdRef.current = {
      id: e.pointerId, x: e.clientX, y: e.clientY,
      timer: window.setTimeout(() => {
        holdRef.current = null;
        heldRef.current = true;
        showLens({ x: at.x, y: at.y - (R + HOLD_LIFT) }, at);
        setPinned(false);
        navigator.vibrate?.(8);
      }, HOLD_MS),
    };
  };
  const onUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (dismissedRef.current === e.pointerId) { dismissedRef.current = null; return; }
    const pan = panRef.current;
    panRef.current = null;
    // A drag that panned the window is not a click.
    if (pan?.moved) { setPanning(false); pressRef.current = null; return; }
    if (e.pointerType === 'mouse') {
      const press = pressRef.current;
      pressRef.current = null;
      if (!press) return;
      const at = local(e);
      // A click on the pile unrolls it; unrolled, a click on the squeezed graph folds it back — even while the lens,
      // put away there, still shrinks over whoever it last showed — on someone follows them, and anywhere else folds.
      // On the histogram, a click magnifies where it is (3a) — but on a search's mark it follows them, as it does
      // magnified or in the floors on anyone.
      if (onPile(at)) { unroll(); return; }
      if (onSqueezed(at)) { fold(); return; }
      if (layout?.view === 'hist' && !tail && !foundPick) { magnifyAt(payAt(at.x)); return; }
      if (pick) { if (who) toggleFollow(who, pick); return; }
      if (tail) fold();
      return;
    }
    // Magnified, a tap rings whoever is under the finger, and their card stays.
    if (layout?.view === 'magnify') {
      const at = local(e);
      setLensAt(at);
      setLensFrom(null);
      setPointer(at);
      setPinned(true);
      return;
    }
    // A finger: lifted from a hold, the lens stays where it was; a tap puts it there — or, on the pile, unrolls
    // it, and on the squeezed graph folds it back.
    if (heldRef.current) { heldRef.current = false; setPinned(true); return; }
    if (holdRef.current) {
      clearHold();
      const at = local(e);
      if (onPile(at)) { unroll(); return; }
      if (onSqueezed(at)) { fold(); return; }
      // A tap on the histogram magnifies where it is (3a) — on a search's mark it brings their card up, as a held finger
      // brings the lens up anywhere.
      if (layout?.view === 'hist' && !tail && !markNear(at)) { magnifyAt(payAt(at.x)); return; }
      showLens({ x: at.x, y: at.y - (R + HOLD_LIFT) }, at);
      setPinned(true);
    }
  };
  const onCancel = () => { clearHold(); heldRef.current = false; panRef.current = null; setPanning(false); };
  const onLeave = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'mouse') return;
    setOverPile(false);
    setOverFold(null);
    if (pinned) return;
    setLensAt(null);
    setPointer(null);
  };
  // While a held lens follows the finger, the finger moves the lens, not the page.
  useEffect(() => {
    const el = plotRef.current;
    if (!el) return;
    const block = (e: TouchEvent) => { if (heldRef.current || fullRef.current) e.preventDefault(); };
    el.addEventListener('touchmove', block, { passive: false });
    return () => el.removeEventListener('touchmove', block);
  }, [layout]);
  // A pinned lens goes at a tap anywhere off the plot.
  useEffect(() => {
    if (!pinned) return;
    const away = (e: PointerEvent) => {
      const t = e.target as Node;
      if (plotRef.current?.contains(t) || cardRef.current?.contains(t)) return;
      setPinned(false);
      setLensAt(null);
      setPointer(null);
      setLensFrom(null);
    };
    document.addEventListener('pointerdown', away, true);
    return () => document.removeEventListener('pointerdown', away, true);
  }, [pinned]);
  // The keyboard: the plot is a slider over pay. The arrows move the lens a column ($1k; with Shift $10k),
  // Home and End go to the ends, Enter opens the person at its centre, and Escape puts it away.
  // In the floors, over the middle of a floor's people.
  const keyFloor = (f: number) => {
    const fl = layout?.floors?.[f], fx = layout?.floorX;
    if (!layout || !fl || !fx) return null;
    const rows = Math.max(1, Math.ceil(fl.n / layout.grid.per));
    return { x: fx.left + (Math.min(fl.n, layout.grid.per) * layout.grid.pitch) / 2, y: fl.base - Math.min(rows * layout.grid.pitch, fl.h) / 2 };
  };
  const keyAt = (c: number) => {
    if (!strata || !layout) return null;
    if (layout.floors) return keyFloor(c);
    const x = Math.min(layout.mainW - 1, (c + 0.5) * layout.colW);
    // Under a filter, among its people in the column, not on the column's middle: by type, then salary, a group
    // stands in a band of its own, and the middle could be a faded square, with no one to name.
    let lo = Infinity, hi = -Infinity;
    if (dim) for (let i = 0; i < strata.col.length; i++) if (strata.col[i] === c && !dim.main[i]) { lo = Math.min(lo, layout.my[i]); hi = Math.max(hi, layout.my[i]); }
    const mid = lo <= hi ? (lo + hi + layout.grid.sq) / 2 : (colTopY(strata, layout, c) + layout.base) / 2;
    const y = Math.max(PIN_BAND + R / 2, Math.min(layout.base - 4, mid));
    return { x, y };
  };
  // Unrolled, the arrows walk the tail's people by pay (with Shift ten at a time): the lens over each in turn,
  // lifted clear of the floor and showing what is round them.
  const keyTail = (r: number) => {
    if (!layout || !tailOrder.length) return;
    const k = Math.max(0, Math.min(tailOrder.length - 1, r));
    tailRankRef.current = k;
    const j = tailOrder[k];
    const sq = { x: layout.px[j] + layout.grid.sqW / 2, y: layout.py[j] + layout.grid.sq / 2 };
    const lifted = { x: sq.x, y: Math.max(PIN_BAND + R / 2, Math.min(sq.y, layout.base - R - 6)) };
    showLens(lifted, lifted.y === sq.y ? null : sq);
  };
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (!layout) return;
    // Magnified: the arrows pan the window a column ($5k; with Shift $25k), Home and End to the ends, Enter follows
    // whoever is ringed, and Escape lets go of them, then zooms back out.
    if (layout.view === 'magnify') {
      const step = (e.shiftKey ? 5 : 1) * COL_DOLLARS;
      const to: Record<string, number> = { ArrowRight: magLeft + step, ArrowUp: magLeft + step, ArrowLeft: magLeft - step, ArrowDown: magLeft - step, PageUp: magLeft + 5 * COL_DOLLARS, PageDown: magLeft - 5 * COL_DOLLARS, Home: 0, End: MAG_LEFT_MAX };
      if (e.key in to) { e.preventDefault(); panTo(to[e.key]); return; }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (pick && who) toggleFollow(who, pick); }
      return;
    }
    if (layout.tail) {
      const r = tailRankRef.current ?? 0;
      const step = e.shiftKey ? 10 : 1;
      const last = tailOrder.length - 1;
      const to: Record<string, number> = { ArrowRight: r + step, ArrowUp: r + step, ArrowLeft: r - step, ArrowDown: r - step, PageUp: r + 10, PageDown: r - 10, Home: 0, End: last };
      if (e.key in to) { e.preventDefault(); keyTail(to[e.key]); return; }
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (pick && who) toggleFollow(who, pick); }
      return;
    }
    // A column at a time ($5k; with Shift $25k) — or in the floors, a floor at a time.
    const floors = layout.view === 'floors';
    const c = floors ? lensFloor ?? floorOf(median ?? 0) : lensCol ?? Math.floor((median ?? 0) / COL_DOLLARS);
    const last = floors ? FLOORS - 1 : COLS - 1;
    const step = e.shiftKey ? 5 : 1;
    let next: number | null = null;
    switch (e.key) {
      case 'ArrowRight': case 'ArrowUp': next = Math.min(last, c + step); break;
      case 'ArrowLeft': case 'ArrowDown': next = Math.max(0, c - step); break;
      case 'PageUp': next = Math.min(last, c + 5); break;
      case 'PageDown': next = Math.max(0, c - 5); break;
      case 'Home': next = 0; break;
      case 'End': next = last; break;
      case 'Enter': case ' ':
        e.preventDefault();
        if (pick && who) toggleFollow(who, pick);
        return;
      // One layer at a time: the person followed, then the lens — and on to the page's own Escape (full page: a
      // filter off, then full page closed) — then, on the page, the filter.
      case 'Escape':
        if (follow) { e.preventDefault(); setFollow(null); return; }
        if (lensAt) { setLensAt(null); setPointer(null); return; }
        if (!full && clearFilter) { e.preventDefault(); clearFilter(); }
        return;
      default: return;
    }
    e.preventDefault();
    const at = keyAt(next);
    if (at) showLens(at); else { setLensAt(null); setPointer(null); }
  };

  // ── Full page ──
  const panelRef = useRef<HTMLDivElement>(null);
  const placeholderRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  // The card's own height, as drawn (a long title wraps, the history comes in later): kept inside the plot by it.
  const [cardH, setCardH] = useState(CARD_H);
  useLayoutEffect(() => {
    const el = cardRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setCardH((h) => (Math.abs(h - el.offsetHeight) < 1 ? h : el.offsetHeight)));
    ro.observe(el);
    return () => ro.disconnect();
  });
  const growFromRef = useRef<DOMRect | null>(null);
  const closingRef = useRef(false);
  const refocusRef = useRef(false);
  const fullRef = useRef(false);
  fullRef.current = full;
  const fullChangeRef = useRef(onFullChange);
  fullChangeRef.current = onFullChange;
  const peelRef = useRef(onPeel);
  peelRef.current = onPeel;
  useEffect(() => { fullChangeRef.current?.(full); }, [full]);
  const closeFull = () => {
    const el = panelRef.current, ph = placeholderRef.current;
    if (!fullRef.current || closingRef.current) return;
    refocusRef.current = true;
    if (!el || !ph || prefersReducedMotion()) { setFull(false); return; }
    closingRef.current = true;
    const frames = flipFrames(ph.getBoundingClientRect(), el.getBoundingClientRect()).reverse();
    const anim = el.animate(frames, { duration: FULL_MS, easing: 'cubic-bezier(0.4, 0, 1, 1)', fill: 'forwards' });
    scrimRef.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FULL_MS, fill: 'forwards' });
    el.dataset.full = 'closing';
    const done = () => { closingRef.current = false; setFull(false); };
    anim.onfinish = done;
    anim.oncancel = done;
  };
  const closeFullRef = useRef(closeFull);
  closeFullRef.current = closeFull;
  const openFull = () => {
    const el = panelRef.current;
    if (!el || fullRef.current) return;
    growFromRef.current = el.getBoundingClientRect();
    setPageH(el.offsetHeight);
    const pad = phone ? FULL_PAD.phone : FULL_PAD.wide;
    setFullH(Math.max(baseH, Math.floor(window.innerHeight - 2 * pad - (el.offsetHeight - H))));
    setLensAt(null);
    setPointer(null);
    setPinned(false);
    fitTries.current = 0;
    setFull(true);
  };
  // Asked for by the address: full page once the panel is there to grow from.
  const startedRef = useRef(false);
  useEffect(() => {
    if (!startFull || startedRef.current || !strata || !panelRef.current) return;
    startedRef.current = true;
    openFull();
  });
  useEffect(() => {
    if (!openFullRef) return;
    openFullRef.current = () => openFull();
    return () => { openFullRef.current = null; };
  });
  useEffect(() => {
    if (!full) return;
    const root = document.documentElement;
    root.classList.add('hero-full-open');
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      const el = panelRef.current, at = document.activeElement;
      if (el && at && at !== document.body && !el.contains(at)) return;
      // A filter comes off before full page closes: one layer at a time.
      if (peelRef.current?.()) { e.preventDefault(); return; }
      closeFullRef.current();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => { root.classList.remove('hero-full-open'); document.removeEventListener('keydown', onKeyDown); };
  }, [full]);
  // The plot's height full page: the window's, less the room round the panel and everything in it that is not
  // the plot — measured, since the toolbar carries the search there and the legend wraps — and again on a
  // resize. Opening, the panel grows out of its place only once that height has settled: the first guess
  // (from the panel on the page) is re-measured before the first paint, and a grow aimed at the guess
  // started off its place.
  const fullHRef = useRef(fullH);
  fullHRef.current = fullH;
  // A few tries an opening (or a resize): a height that changes what it is measured against — a scrollbar
  // that comes and goes, a legend that wraps differently at the width it leaves — would otherwise measure
  // again on every render, and the panel never holds still.
  const fitTries = useRef(0);
  const fitFull = useCallback(() => {
    const el = panelRef.current;
    if (!el || fitTries.current >= 3) return true;
    const pad = phone ? FULL_PAD.phone : FULL_PAD.wide;
    const next = Math.max(baseH, Math.floor(window.innerHeight - 2 * pad - (el.offsetHeight - H)));
    if (Math.abs(fullHRef.current - next) < 2) return true;
    fitTries.current++;
    setFullH(next);
    return false;
  }, [phone, baseH, H]);
  useLayoutEffect(() => {
    if (!full) return;
    const el = panelRef.current;
    if (!fitFull() || !el) return;
    const from = growFromRef.current;
    if (!from) return;
    growFromRef.current = null;
    if (prefersReducedMotion()) return;
    el.animate(flipFrames(from, el.getBoundingClientRect()), { duration: FULL_MS, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
    scrimRef.current?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: FULL_MS, easing: 'ease-out' });
  });
  useEffect(() => {
    if (!full) return;
    const onResize = () => { fitTries.current = 0; fitFull(); };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [full, fitFull]);
  useLayoutEffect(() => {
    if (!full && refocusRef.current) {
      refocusRef.current = false;
      toggleRef.current?.focus();
    }
  }, [full]);
  useEffect(() => () => clearHold(), []);

  // Its room held until the people are in (app.css, `.hero-dist-holder`): drawn from nothing, the panel pushed the
  // page's links and notes 590px down under the reader as it arrived.
  if (!strata) return <div className="hero-dist-holder" aria-hidden />;

  // The way to full page is an icon, named on its title: the labelled ways to look closer were two, side by side
  // ("Magnify", "Full page graph"), and Magnify is the one that shows people. Open, the way out keeps its words.
  const fullToggle = phone || !full ? (
    <ActionIcon ref={toggleRef} variant={full ? 'filled' : 'light'} color="accent" size="md"
      className={`hero-dist-full-toggle${full ? '' : ' accent-adaptive-text'}`} title={full ? undefined : 'Full page graph'}
      aria-label={full ? 'Exit full page' : 'Full page graph'} onClick={full ? closeFull : openFull} data-autofocus={full || undefined}>
      {full ? <IconX size={ICON.control} /> : <IconArrowsMaximize size={ICON.control} />}
    </ActionIcon>
  ) : (
    <Button ref={toggleRef} variant={full ? 'filled' : 'light'} color="accent" size="compact-sm"
      className={`hero-dist-full-toggle${full ? '' : ' accent-adaptive-text'}`}
      leftSection={full ? <IconX size={ICON.compact} /> : <IconArrowsMaximize size={ICON.compact} />}
      rightSection={full ? <span className="hero-dist-esc" aria-hidden>Esc</span> : undefined}
      onClick={full ? closeFull : openFull} data-autofocus={full || undefined}>
      {full ? 'Exit full page' : 'Full page graph'}
    </Button>
  );
  const clearFilter = solo != null && !lit ? () => setSolo(null) : onClearGroup;
  const chip = group ? (
    <div className="strata-chip" data-pending={group.pending || undefined}>
      <span>
        {group.pending
          ? `${group.name} · …`
          : filterStats && filterStats.count > 0
            ? `${filterStats.name} · ${num(filterStats.count)} ${filterStats.count === 1 ? 'person' : 'people'} · median ${fmtK(filterStats.median ?? 0)} · ${vsCampus(filterStats.median, median)}`
            : `No one on the graph is ${group.name}`}
      </span>
      {clearFilter && !previewing && <CloseButton size="sm" aria-label={`Clear ${group.name}`} onClick={clearFilter} />}
    </div>
  ) : filterStats ? (
    <div className="strata-chip">
      <span>{`${filterStats.name} · ${num(filterStats.count)} people · median ${fmtK(filterStats.median ?? 0)} · ${vsCampus(filterStats.median, median)}`}</span>
      <CloseButton size="sm" aria-label={`Clear ${filterStats.name}`} onClick={() => setSolo(null)} />
    </div>
  ) : (
    <Text size="sm" c="dimmed" className="strata-count">{num(total)} people{snapshotLabel ? ` · ${snapshotLabel}` : ''}</Text>
  );

  // The readout's width, so it can be kept inside the plot: its words at the pill's size, and its padding.
  const readoutW = readout ? Math.ceil(measureText(readout, 12) * 1.08 + 20) : 0;
  const lensY = lensAt?.y ?? 0;
  const pillTop = lensAt ? (lensY - R - 34 >= 0 ? lensY - R - 34 : lensY + R + 8) : 0;
  // Beside the loupe — or magnified, where there is none, beside the ringed square.
  const cardAt = layout?.view === 'magnify' && pick ? { x: pick.x, gap: pick.s / 2 + 16 } : lensAt ? { x: lensAt.x, gap: R + 12 } : null;
  const cardSide = cardAt && cardAt.x + cardAt.gap + CARD_W <= plotW ? 'right' : 'left';
  const cardLeft = cardAt ? (cardSide === 'right' ? cardAt.x + cardAt.gap : Math.max(0, cardAt.x - cardAt.gap - CARD_W)) : 0;
  // Level with the square under the pointer, and clear of the readout where the two would cross.
  // Over the loupe — and, with a card beside it, slid clear of the card's side where there is room.
  const pillCentred = lensAt ? Math.max(0, Math.min(plotW - readoutW, lensAt.x - readoutW / 2)) : 0;
  const pillClear = cardSide === 'right' ? Math.min(pillCentred, cardLeft - 8 - readoutW) : Math.max(pillCentred, cardLeft + CARD_W + 8);
  const pillLeft = lensAt && pick && pillClear >= 0 && pillClear <= plotW - readoutW ? pillClear : pillCentred;
  const crossesPill = lensAt && cardLeft < pillLeft + readoutW && pillLeft < cardLeft + CARD_W;
  const cardTop = pick
    ? Math.max(0, Math.min(H - cardH, Math.max(crossesPill && pillTop < lensY ? pillTop + 32 : 0, pick.y - cardH / 2)))
    : 0;
  // The magnified window's name: to the pile's column, the pile's own.
  const magHi = magLeft + MAG_COLS * COL_DOLLARS;
  const magWindowText = `${fmtK(magLeft)}–${magHi > COLS * COL_DOLLARS ? `${fmtK(COLS * COL_DOLLARS)}+` : fmtK(magHi)}`;
  const readText = layout?.view === 'magnify'
    ? `${magWindowText} magnified · the arrow keys move it, Escape zooms out`
    : readout ?? 'Move along the pay distribution with the arrow keys';
  const pickKind = pick ? (pick.field === 'main' ? strata.kind[pick.index] : strata.pileKind[pick.index]) : null;
  // What the graph shows, said in words, and its columns in $10k bands with each type's people.
  const bandKinds = strata.names.map((_, k) => k).filter((k) => (cats ?? []).some((c) => c.kind === k && c.n > 0));
  const bands = (() => {
    const per = 10_000 / COL_DOLLARS, bandsN = COLS / per;
    const out = Array.from({ length: bandsN + 1 }, (_, b) => ({
      label: b < bandsN ? `${fmtK(b * 10_000)}–${fmtK((b + 1) * 10_000)}` : `${fmtK(cap ?? 250_000)} or more`,
      n: 0, byKind: new Array<number>(strata.names.length).fill(0),
    }));
    for (let i = 0; i < strata.col.length; i++) { const b = out[Math.floor(strata.col[i] / per)]; b.n++; b.byKind[strata.kind[i]]++; }
    const pile = out[out.length - 1];
    for (let j = 0; j < strata.pileKind.length; j++) { pile.n++; pile.byKind[strata.pileKind[j]]++; }
    return out;
  })();
  const topPay = strata.pilePay ? strata.pilePay.reduce((m, v) => Math.max(m, v), 0) : null;
  const summary = [
    `${num(total)} people paid${snapshotLabel ? ` in ${snapshotLabel}` : ''}, one square each, by pay from $0 to ${fmtK(cap ?? 250_000)}.`,
    median != null ? `The median is ${usd(median)}${p25 != null && p75 != null ? `; the middle half are paid between ${usd(p25)} and ${usd(p75)}` : ''}.` : '',
    strata.pileKind.length ? `${num(strata.pileKind.length)} are paid ${fmtK(cap ?? 250_000)} or more${topPay ? `; the top salary is ${usd(topPay)}` : ''}.` : '',
    cats?.length ? `By type: ${cats.map((c) => `${c.name}, ${num(c.n)}${c.median != null ? `, median ${usd(c.median)}` : ''}`).join('; ')}.` : '',
  ].filter(Boolean).join(' ');
  // The followed person's chip: who, and — where the snapshot shown has no such person — that they are not on
  // the payroll then; a way to open them, and to stop.
  const followTitle = follow ? (namesHere?.get(follow.key)?.title ?? follow.title) : null;
  const followChip = follow ? (
    <div className="strata-follow-chip" data-absent={!followSpot || undefined}>
      <span>Following {follow.name}{followTitle ? ` · ${followTitle}` : ''}{followSpot ? '' : ' · not on payroll this snapshot'}</span>
      {followSpot && followProp && (
        <button type="button" className="strata-follow-open"
          onClick={() => openAt({ key: follow.key, name: follow.name, title: followTitle, school: null, pay: followProp.pay }, followSpot)}>
          Open
        </button>
      )}
      <CloseButton size="sm" aria-label={`Stop following ${follow.name}`} onClick={() => setFollow(null)} />
    </div>
  ) : null;

  // Magnified: the columns in view (their middles on the plot).
  const magCols = layout?.view === 'magnify'
    ? Array.from({ length: COLS + 1 }, (_, b) => b).filter((b) => { const x = (b + 0.5) * layout.colW - layout.ox; return x > 0 && x < plotW; })
    : [];

  const panel = (
    <div
      ref={panelRef}
      className={`hero-dist strata glass${full ? ' hero-dist-full' : ''}`}
      data-full={full ? 'on' : 'off'}
      data-view={view}
      role={full ? 'dialog' : undefined}
      aria-modal={full || undefined}
      aria-label={full ? 'Pay distribution, full page' : undefined}
    >
      <div className="hero-dist-controls strata-toolbar">
        {full && search && <div className="hero-dist-search">{search}</div>}
        <div className="strata-toolbar-left">
          {chip}{followChip}
          {/* How to read and use what is shown (3a's hint), by view, for a mouse or a finger: in the room the toolbar
              leaves, so it costs the page no height. */}
          {earlier
            ? <Text size="xs" className="strata-hint strata-earlier">Earlier snapshot · latest is {latestLabel}</Text>
            : <Text size="xs" className="strata-hint" data-view={layout?.view ?? view}>{hint}</Text>}
        </div>
        <div className="strata-toolbar-right">
          {fullToggle}
        </div>
      </div>

      {/* Above the plot (3a): each type in the legend's order with its people in the snapshot shown; a click shows it alone. */}
      {(
        <div className="hero-dist-legend strata-legend" data-solo={solo ?? undefined}>
          {/* The views (3a): histogram or floors, and the histogram magnified. */}
          <div className="strata-view-controls">
            <SegmentedToggle ariaLabel="View" className="strata-view" value={view === 'floors' ? 'floors' : 'hist'} onChange={(v) => switchView(v as StrataView)}
              options={[{ id: 'hist', label: 'Histogram' }, { id: 'floors', label: 'Floors' }]} />
            {/* Magnify (3a): in at the median, or out again — filled while magnified, the way out, as full page's is. */}
            {phone ? (
              <ActionIcon variant={view === 'magnify' ? 'filled' : 'default'} color="accent" size="md" className="strata-magnify"
                aria-label={view === 'magnify' ? 'Full view' : 'Magnify'} onClick={() => (view === 'magnify' ? switchView('hist') : magnifyAt(median ?? 0))}>
                {view === 'magnify' ? <IconZoomOut size={ICON.control} /> : <IconZoomIn size={ICON.control} />}
              </ActionIcon>
            ) : (
              <Button variant={view === 'magnify' ? 'filled' : 'default'} color="accent" size="compact-sm" className="strata-magnify"
                leftSection={view === 'magnify' ? <IconZoomOut size={ICON.compact} /> : <IconZoomIn size={ICON.compact} />}
                onClick={() => (view === 'magnify' ? switchView('hist') : magnifyAt(median ?? 0))}>
                {view === 'magnify' ? 'Full view' : 'Magnify'}
              </Button>
            )}
          </div>
          {/* The types, or — while a raises-and-cuts step moves and holds, and all through Fast's play — what its colours
              mean, counted: one in the other's place, both laid out, so the row is as tall whichever shows and the plot
              never moves under it. */}
          <div className="strata-legend-body">
            {step?.counts && (
              <div className="strata-change-legend" data-step-counts data-on={changeShown || undefined} aria-hidden={!changeShown || undefined}>
                {stepFrom != null && snaps[stepFrom] && <Text span size="xs" className="strata-legend-meta strata-change-since">since {bareLabel(snaps[stepFrom].label)}</Text>}
                {([['up', step.counts.up, 'moved up'], ['down', step.counts.down, 'moved down'], ['new', step.counts.joined, 'joined'], ['left', step.counts.left, 'left']] as const).map(([k, v, label]) => (
                  // The count, then the swatch against its words (I12): the count's room (its widest, so nothing moves
                  // as it counts) on its left, where it parts one item from the last, never between swatch and words.
                  <span key={k} className="hero-dist-legend-item strata-change-item" data-change={k}>
                    <Text span size="xs" fw={600} className="strata-change-n">{num(v)}</Text>
                    <span className="hero-dist-swatch strata-change-swatch" aria-hidden data-change={k} />
                    <Text span size="xs">{label}</Text>
                  </span>
                ))}
              </div>
            )}
            {cats && (
              <div className="strata-legend-types" data-on={!changeShown || undefined} aria-hidden={changeShown || undefined}>
                <Text span size="xs" c="dimmed" className="hero-dist-legend-lead"
                  title={`Someone with several jobs is coloured by their main one, the highest FTE. ${canHover ? 'Click' : 'Tap'} a type to show it alone`}>
                  By main appointment
                </Text>
                {cats?.map((c) => (
                  <button key={c.name} type="button" className="hero-dist-legend-item strata-legend-item" data-category={c.name} data-n={c.n}
                    title={`${c.name}: ${num(c.n)} ${c.n === 1 ? 'person' : 'people'}${c.median != null ? `, median ${usd(c.median)}` : ''}. ${canHover ? 'Click' : 'Tap'} to show them alone`}
                    aria-pressed={solo === c.kind} onClick={() => setSolo((s) => (s === c.kind ? null : c.kind))}>
                    <span className="hero-dist-swatch" aria-hidden style={{ backgroundColor: kindInks[c.kind] }} />
                    <Text span size="xs" fw={600}>{c.name}</Text>
                    <Text span size="xs" className="strata-legend-meta">{num(c.n)}</Text>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      <div
        ref={plotRef}
        className="hero-dist-main strata-plot"
        style={{ position: 'relative', height: H, cursor: layout?.view === 'magnify' ? (panning ? 'grabbing' : 'grab') : lensAt && canHover ? 'none' : overPile || overFold ? 'pointer' : undefined }}
        data-lens={lensAt ? 'on' : 'off'}
        data-who={whoIs == null ? 'off' : whoIs === 'loading' ? 'loading' : 'ready'}
        data-filter={group?.name ?? (solo != null ? strata.names[solo] : undefined)}
        data-group-count={filterStats?.count}
        data-group-median={filterStats?.median ?? undefined}
        data-tail={tail ? 'on' : 'off'}
        data-view={layout?.view ?? view}
        data-zoom={layout && layout.view !== 'magnify' ? (layout.view === 'floors' ? LOUPE_ZOOM.floors : LOUPE_ZOOM.hist) : undefined}
        data-over-pile={overPile || undefined}
        data-pick={pick ? `${pick.field}:${pick.index}` : undefined}
        data-pick-size={pick ? pick.s.toFixed(2) : undefined}
        data-lens-at={lensAt ? `${Math.round(lensAt.x)},${Math.round(lensAt.y)}` : undefined}
        data-pinned={pinned || undefined}
        data-follow={follow ? follow.key : undefined}
        data-squares={`${strata.col.length}:${strata.pileKind.length}`}
        onPointerMove={onMove} onPointerLeave={onLeave} onPointerDown={onDown} onPointerUp={onUp} onPointerCancel={onCancel}
        tabIndex={0} role="slider" aria-orientation="horizontal" aria-label="Pay distribution" aria-describedby={summaryId}
        aria-valuemin={0} aria-valuemax={tail ? tail.top : COLS * COL_DOLLARS}
        aria-valuenow={tail ? Math.round(((lensFrom ?? lensAt)?.x ?? 0) / tail.scale) : layout?.view === 'magnify' ? magLeft : layout?.floors ? floorPay(lensFloor ?? floorOf(median ?? 0)) : (lensCol ?? Math.floor((median ?? 0) / COL_DOLLARS)) * COL_DOLLARS} aria-valuetext={readText}
        onKeyDown={onKey}
        onFocus={(e) => {
          if (lensAt || !e.currentTarget.matches(':focus-visible')) return;
          if (tail) { keyTail(tailRankRef.current ?? 0); return; }
          if (layout?.view === 'magnify') return;
          const at = keyAt(layout?.floors ? floorOf(median ?? 0) : Math.floor((median ?? 0) / COL_DOLLARS));
          if (at) showLens(at); else { setLensAt(null); setPointer(null); }
        }}
        onBlur={() => { if (!pinned && !canHover) return; if (!pinned) { setLensAt(null); setPointer(null); } }}
      >
        {layout && (
          <>
            {/* The count scale: before the field, so behind its squares; each line's number over its left end, in
                the room the lowest-paid columns leave. */}
            <svg className="strata-scale strata-hist-only" width={plotW} height={H} aria-hidden style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
              {scaleLines.map((l) => <line key={l.n} x1={0} x2={plotW} y1={l.y} y2={l.y} />)}
            </svg>
            {scaleLines.map((l, k) => (
              <span key={l.n} className="strata-scale-label strata-hist-only" aria-hidden style={{ top: l.y }}>
                {num(l.n)}{k === scaleLines.length - 1 && !phone ? ' people' : ''}
              </span>
            ))}
            <StrataField
              ref={fieldRef} className="hero-dots strata-field" strata={strata} layout={layout} kindInks={kindInks}
              dim={dim} matchSearch={!!lit} marks={marks} big={big}
              lensAt={lensAt} lensFrom={lensFrom} pointer={pointer} lensR={R} onPick={setPick} onMoving={onMoving} onLanded={onLanded} onPhase={setPhase}
              step={step} skipHold={skipHold} hold={!onScreen} follow={followProp}
            />
            {/* Said to a screen reader by the timeline's own line, as each step lands. */}
            {whenShown && <div className="strata-when" aria-hidden data-tail={tail ? 'on' : undefined}>{snaps[at].label}</div>}
            <svg className="strata-guides" width={plotW} height={H} aria-hidden style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none' }}>
              {pins.map((p) => (
                <line key={p.key} className={`strata-pin-line strata-pin-${p.key} strata-hist-only`} x1={p.x} x2={p.x} y1={p.y1} y2={p.y2}
                  style={p.ink ? ({ stroke: p.ink } as CSSProperties) : undefined} />
              ))}
              <line className="strata-baseline strata-hist-only" x1={0} x2={plotW} y1={layout.base + 0.5} y2={layout.base + 0.5} />
              {/* Before the pile, a break: it is everyone past the axis's end in one column, not a spike at $250k. */}
              {layout.view === 'hist' && layout.pileW > 0 && (
                <line className="strata-pile-break strata-hist-only" x1={Math.round((layout.mainW + layout.pileLeft) / 2) + 0.5} x2={Math.round((layout.mainW + layout.pileLeft) / 2) + 0.5}
                  y1={PIN_BAND} y2={layout.base + 6} />
              )}
              {/* The floors (3a): a hairline under each, and the median's floor marked at its left. */}
              {floorsRef.current?.floorX && (
                <g className="strata-floors-only">
                  {floorsRef.current.floors!.map((f, k) => (
                    <line key={k} className="strata-floor-rule" x1={floorsRef.current!.floorX!.left - 6} x2={floorsRef.current!.floorX!.right + 6}
                      y1={Math.round(f.base + 2) + 0.5} y2={Math.round(f.base + 2) + 0.5} />
                  ))}
                  {median != null && (() => {
                    const f = floorsRef.current!.floors![floorOf(median)];
                    return <rect className="strata-floor-median" x={floorsRef.current!.floorX!.left - (phone ? 5 : 9)} y={f.base - f.h} width={2} height={f.h} />;
                  })()}
                </g>
              )}
              {/* The pile under the pointer: outlined, as what a click there unrolls. */}
              {overPile && pileTop != null && (
                <rect className="strata-pile-ring" x={layout.pileLeft + 0.5} y={pileTop - 3.5} width={layout.pileW - 1} height={layout.base - pileTop + 3} rx={3} />
              )}
              {/* Unrolled: where the graph used to end, and the top salary ringed at the far end — a lone square there is easy to miss. */}
              {tail && (
                <>
                  <line className="strata-tail-edge" x1={tail.capX + 0.5} x2={tail.capX + 0.5} y1={Math.max(PIN_BAND, layout.peakY - 6)} y2={layout.base} />
                  <circle className="strata-tail-top" cx={layout.px[tail.topIndex] + layout.grid.sqW / 2} cy={layout.py[tail.topIndex] + layout.grid.sq / 2} r={6} />
                </>
              )}
            </svg>
            {tail && (
              <div className="strata-tail-edge-label" style={{ left: tail.capX + 6, top: Math.max(PIN_BAND, layout.peakY - 6) }}>{fmtK(cap ?? 250_000)}{phone ? '' : ", the graph's edge"}</div>
            )}
            {pins.filter((p) => !p.unlabelled).map((p) => (
              <div key={p.key} className={`strata-pin strata-pin-label-${p.key} strata-hist-only`} data-strong={p.strong || undefined} data-filter={p.filter || undefined}
                style={{ left: p.left, top: p.top, width: p.w, ...(p.ink ? { color: p.ink } : {}) }}>
                {p.text}{p.change && <span className="strata-pin-change" data-up={p.change.up || undefined} data-down={!p.change.up || undefined}> {p.change.text}</span>}
              </div>
            ))}
            {/* Magnified (3a): the whole distribution in a strip over the plot, the window outlined on it — a press or a
                drag there moves the window — and each column in view counted over its bar. */}
            {layout.view === 'magnify' && (() => {
              const bw = plotW / (COLS + 1), counts = [...strata.colCount, strata.pileKind.length];
              const winX = (magLeft / COL_DOLLARS) * bw, winW = MAG_COLS * bw;
              const jump = (e: ReactPointerEvent<HTMLDivElement>) => {
                const b = e.currentTarget.getBoundingClientRect();
                panTo(((e.clientX - b.left) / bw) * COL_DOLLARS - (MAG_COLS * COL_DOLLARS) / 2);
              };
              return (
                <div className="strata-strip" aria-hidden style={{ height: STRIP_BAND - 6 }}
                  onPointerDown={(e) => { e.stopPropagation(); try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* gone */ } jump(e); }}
                  onPointerMove={(e) => { e.stopPropagation(); if (e.currentTarget.hasPointerCapture?.(e.pointerId)) jump(e); }}
                  onPointerUp={(e) => e.stopPropagation()}>
                  <span className="strata-strip-label" style={{ left: Math.min(plotW - 96, Math.max(0, winX)) }}>{magWindowText}</span>
                  <svg width={plotW} height={STRIP.bars + 4} style={{ position: 'absolute', left: 0, top: STRIP.label }}>
                    {counts.map((n, b) => {
                      const h = Math.max(1, (n / Math.max(1, layout.peak)) * (STRIP.bars - 2));
                      const inWin = (b + 1) * bw > winX + 1 && b * bw < winX + winW - 1;
                      return <rect key={b} className="strata-strip-bar" data-in={inWin || undefined} x={b * bw + 1} y={STRIP.bars + 1 - h} width={Math.max(1, bw - 2)} height={h} />;
                    })}
                    <rect className="strata-strip-window" x={winX + 0.5} y={0.5} width={Math.max(1, winW - 1)} height={STRIP.bars + 3} rx={2} />
                  </svg>
                  {[0, 50_000, 100_000, 150_000, 200_000].map((v) => (
                    <span key={v} className="strata-strip-tick" style={{ left: (v / COL_DOLLARS) * bw, top: STRIP.label + STRIP.bars + 5, transform: v ? undefined : 'none' }}>{v ? fmtK(v) : '$0'}</span>
                  ))}
                  <span className="strata-strip-tick" style={{ left: (COLS + 0.5) * bw, top: STRIP.label + STRIP.bars + 5 }}>{fmtK(cap ?? 250_000)}+</span>
                </div>
              );
            })()}
            {layout.view === 'magnify' && magCols.map((b) => {
              const n = b === COLS ? strata.pileKind.length : strata.colCount[b];
              return (
                <span key={b} className="strata-mag-count" data-col={b} style={{ left: (b + 0.5) * layout.colW - layout.ox, top: Math.max(STRIP_BAND - 4, layout.base - colHeight(n, layout.grid) - 18) }}>
                  {num(n)}
                </span>
              );
            })}
            {/* Each floor's band at its left, the median's named; its people at its right. */}
            {floorsRef.current?.floorX && (
              <div className="strata-floors-only strata-floor-labels" aria-hidden>
                {floorsRef.current.floors!.map((f, k) => {
                  const mid = median != null && floorOf(median) === k;
                  return (
                    <div key={k} className="strata-floor" data-floor={k} data-median={mid || undefined} style={{ top: f.base - f.h / 2 }}>
                      <span className="strata-floor-label" style={{ right: plotW - floorsRef.current!.floorX!.left + (phone ? 8 : 16) }}>
                        {phone && k === 0 ? '<$30k' : floorLabel(k)}
                        {mid && !phone && <span className="strata-floor-median-word">Median</span>}
                      </span>
                      <span className="strata-floor-count" style={{ left: floorsRef.current!.floorX!.right + (phone ? 8 : 18) }}>{num(f.n)}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
        {foundLabels.length > 0 && (
          <svg className="hero-found-leaders" width={Math.max(1, plotW)} height={H} aria-hidden style={{ position: 'absolute', left: 0, top: 0, zIndex: Z.local, pointerEvents: 'none' }}>
            {foundLabels.map((l) => (
              <line key={l.key} x1={l.from.x.toFixed(1)} y1={l.from.y.toFixed(1)} x2={l.to.x.toFixed(1)} y2={l.to.y.toFixed(1)}
                stroke="var(--mantine-color-text)" strokeWidth={l.active ? 1.5 : 1} strokeLinecap="round" />
            ))}
          </svg>
        )}
        {foundLabels.map((l) => (
          <div key={l.key} aria-hidden className="hero-found-label" data-active={l.active ? 'on' : undefined}
            style={{ position: 'absolute', left: l.cx, top: l.top, width: l.w, zIndex: Z.local, pointerEvents: 'none', transform: 'translateX(-50%)' }}>
            {l.name}
          </div>
        ))}
        {lensAt && readout && !moving && (
          <div aria-hidden className="strata-readout" style={{ left: pillLeft, top: pillTop }}>
            <span className="chart-tip-pill">{readout}</span>
          </div>
        )}
        {overPile && layout && pileTop != null && !moving && (
          <div aria-hidden className="strata-readout strata-pile-word" style={{ right: 0, top: Math.max(0, pileTop - 34) }}>
            <span className="chart-tip-pill">{pileWord}</span>
          </div>
        )}
        {overFold && !moving && (
          <div aria-hidden className="strata-readout strata-fold-word" style={{ left: overFold.x + 14, top: Math.max(0, overFold.y - 34) }}>
            <span className="chart-tip-pill">{canHover ? 'Click' : 'Tap'} to fold them back into a pile</span>
          </div>
        )}
        {tail && !moving && (
          <div className="strata-tail-note" aria-live="polite">
            <Text size={phone ? 'xs' : 'sm'} fw={700}>The top salary, {usd(tail.top)}, is {Math.round(tail.top / (cap ?? 250_000))}× the {fmtK(cap ?? 250_000)} edge of the graph</Text>
            {/* How to fold them back is the hint's, under the graph. */}
          </div>
        )}
        {lensAt && pick && !moving && (
          <div
            ref={cardRef}
            className="strata-card" data-who={who?.key}
            style={{ left: cardLeft, top: cardTop, width: CARD_W, pointerEvents: pinned ? 'auto' : 'none' }}
            onPointerDown={(e) => e.stopPropagation()} onPointerUp={(e) => e.stopPropagation()}
          >
            {who ? (
              <>
                <div className="strata-card-name">{who.name}</div>
                {who.title && <div className="strata-card-title">{who.title}</div>}
                {(who.department || who.school) && <div className="strata-card-dept">{who.department || who.school}</div>}
                {pickKind != null && (
                  <div className="strata-card-meta">
                    <span className="strata-swatch" style={{ background: kindInks[pickKind] }} />
                    <span>{strata.names[pickKind]}</span>
                  </div>
                )}
                <div className="strata-card-pay">
                  <span>{who.pay != null ? usd(who.pay) : '—'}</span>
                  {moved && <span className="strata-card-change" data-tone={moved.tone}>{moved.text}</span>}
                </div>
                {series && <CardSpark series={series} now={curSnap} first={bareLabel(snaps[0].label)} last={bareLabel(snaps[lastSnap].label)} />}
                {pinned ? (
                  <div className="strata-card-actions">
                    <Button size="compact-xs" variant={follow?.key === who.key ? 'default' : 'filled'} onClick={() => pick && toggleFollow(who, pick)}>
                      {follow?.key === who.key ? 'Stop following' : 'Follow'}
                    </Button>
                    <Button size="compact-xs" variant="default" onClick={() => pick && openAt(who, pick)}>Open</Button>
                  </div>
                ) : (
                  <div className="strata-card-foot">{follow?.key === who.key ? 'Click to stop following' : layout?.view === 'hist' && !tail && !foundPick ? 'Click to magnify here' : 'Click to follow through time'}</div>
                )}
              </>
            ) : (
              <div className="strata-card-title">{whoIs === 'loading' || whoIs == null ? 'Finding who this is…' : 'No one found for this square'}</div>
            )}
          </div>
        )}
      </div>

      {layout && (
        <>
          {/* Under the baseline, the median's mark (3a). */}
          <div className="strata-ruler strata-hist-only" aria-hidden style={{ width: plotW }}>
            {!tail && median != null && <span className="strata-median-mark" style={{ left: payX(layout, median) }} />}
          </div>
          <div className="hero-dist-axis strata-axis" style={{ position: 'relative', width: plotW }}>
            {layout.view !== 'magnify' && ticks.map((v) => (
              <span key={v} className="hero-dist-tick strata-hist-only" style={{ left: xOf(v) }}>{v ? fmtTail(v) : '$0'}</span>
            ))}
            {/* Magnified: each column in view, named. */}
            {layout.view === 'magnify' && magCols.map((b) => (
              <span key={b} className="hero-dist-tick strata-mag-tick" data-col={b} style={{ left: (b + 0.5) * layout.colW - layout.ox }}>
                {b === COLS ? `${fmtK(cap ?? 250_000)}+` : `$${(b * COL_DOLLARS) / 1000}–${((b + 1) * COL_DOLLARS) / 1000}k`}
              </span>
            ))}
            {layout.view === 'hist' && (layout.pileW > 0 || tail) && (canUnroll ? (
              <button type="button" className="hero-dist-pile-label strata-pile-toggle strata-hist-only" aria-expanded={!!tail} onClick={tail ? fold : unroll}
                aria-label={tail
                  ? `Fold the ${num(over)} people at ${fmtK(cap ?? 250_000)} or more back into a pile`
                  : `${num(over)} people at ${fmtK(cap ?? 250_000)} or more: show each at their own pay`}>
                {pileLabel}
              </button>
            ) : (
              <span className="hero-dist-pile-label strata-hist-only">{pileLabel}</span>
            ))}
          </div>
        </>
      )}

      {timeline && snaps.length > 1 && (
        <div className="strata-timeline" data-timeline={tl ? 'ready' : timeline.data === 'loading' ? 'loading' : timeline.data === 'error' ? 'error' : 'off'}
          data-snap={at != null ? snaps[at].id : snaps[lastSnap].id} data-playing={playing || undefined}
          data-step={step?.counts ? `${step.counts.up}:${step.counts.down}:${step.counts.joined}:${step.counts.left}` : undefined}
          data-pace={pace} data-mode={mode} data-phase={phase?.phase} data-phase-at={phase ? Math.round(phase.start) : undefined}>
          <div className="strata-tl-controls">
          {/* Play and its speed, one control (H4). Play keeps words while the timeline loads (I11) — that it is loading,
              a spinner in its icon's place — never a blank button. */}
          <div className="strata-play-group" role="group" aria-label="Play the timeline">
          {phone && chipActive ? (
            <ActionIcon size={28} radius="xl" color="accent" variant="filled" className="strata-play" onClick={onPlay} aria-label={playLabel}
              aria-busy={loadingTl || undefined} onPointerEnter={onPlayPoint} onPointerLeave={offPlayPoint}>
              {loadingTl ? <Loader size={ICON.compact} color="white" /> : playing || waiting ? <IconPlayerPauseFilled size={ICON.compact} /> : <IconPlayerPlayFilled size={ICON.compact} />}
            </ActionIcon>
          ) : (
            <Button size="compact-sm" radius="xl" color="accent" className="strata-play" aria-busy={loadingTl || undefined}
              leftSection={loadingTl ? <Loader size={ICON.compact} color="white" /> : playing || waiting ? <IconPlayerPauseFilled size={ICON.compact} /> : <IconPlayerPlayFilled size={ICON.compact} />}
              onClick={onPlay} onPointerEnter={onPlayPoint} onPointerLeave={offPlayPoint}>
              {playLabel}
            </Button>
          )}
          {/* Skip, beside Pause: always there, and disabled at the latest, so the row never shifts as a snapshot is
              left and come back to. */}
          <ActionIcon size={28} radius="xl" variant="subtle" color="gray" className="strata-skip" onClick={onSkip} disabled={!canSkip}
            aria-label={`Skip to ${latestLabel}`} title={`Skip to ${latestLabel}`}>
            <IconPlayerSkipForwardFilled size={ICON.compact} />
          </ActionIcon>
          {/* On a phone, in the settings, so the row stays two lines over the plot. */}
          {!phone && <SegmentedToggle ariaLabel="Speed" className="strata-speed" value={pace} onChange={(v) => changePace(v as Pace)} options={PACES} />}
          </div>
          {phone && chipActive && chipInput && <TimelineChip input={chipInput} compact />}
          {/* 3a's tweaks: each column's order, and Slow's countdown. */}
          <Popover width={phone ? 300 : 260} position="top-end" withArrow shadow="md" trapFocus returnFocus>
            <Popover.Target>
              <ActionIcon variant="subtle" color="gray" size="md" className="strata-settings" aria-label="Timeline settings">
                <IconAdjustmentsHorizontal size={ICON.control} />
              </ActionIcon>
            </Popover.Target>
            <Popover.Dropdown className="strata-settings-panel">
              <Stack gap="md">
                {phone && <SegmentedToggle label="Speed" ariaLabel="Speed" value={pace} onChange={(v) => changePace(v as Pace)} options={PACES} fullWidth />}
                {/* What a step's colours show, with Play's other settings at every width. It was over the legend, a
                    labelled toggle at the far end of the panel from Play; by employment type is how Play starts, and
                    raises and cuts the closer look, asked for here. */}
                <SegmentedToggle label="Show each step by" ariaLabel="Show each step by" value={mode} onChange={(v) => changeMode(v as StepMode)} options={MODES} fullWidth />
                <SegmentedToggle label="Sort each column by" ariaLabel="Sort each column by" value={byType ? 'type' : 'salary'} onChange={(v) => setByType(v === 'type')} fullWidth
                  options={[{ id: 'type', label: 'Type, then salary' }, { id: 'salary', label: 'Salary' }]} />
                <div>
                  <Eyebrow>Slow’s countdown · {countdown} {countdown === 1 ? 'second' : 'seconds'}</Eyebrow>
                  <Slider className="strata-countdown" min={COUNTDOWN_RANGE[0]} max={COUNTDOWN_RANGE[1]} step={1} value={countdown} onChange={setCountdown}
                    label={(v) => `${v} s`} thumbLabel="Slow’s countdown, seconds" mt={6} />
                </div>
              </Stack>
            </Popover.Dropdown>
          </Popover>
          </div>
          <div className="strata-tl-progress">
          <div className="strata-track">
            <div className="strata-track-dots" role="radiogroup" aria-label="Snapshot"
              onKeyDown={(e) => {
                const now = at ?? lastSnap;
                const to = e.key === 'ArrowRight' || e.key === 'ArrowUp' ? now + 1 : e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? now - 1 : e.key === 'Home' ? 0 : e.key === 'End' ? lastSnap : null;
                if (to == null || to < 0 || to > lastSnap) return;
                e.preventDefault();
                setPlaying(false);
                setPaused(false);
                goTo(to);
                (e.currentTarget.children[to] as HTMLElement | undefined)?.focus();
              }}>
              {snaps.map((sn, i) => {
                const here = (at ?? lastSnap) === i;
                return (
                  <button key={sn.id} type="button" role="radio" aria-checked={here} aria-label={sn.label} tabIndex={here ? 0 : -1}
                    className="strata-track-dot" data-state={here ? 'now' : i < (at ?? lastSnap) ? 'past' : 'next'}
                    onClick={() => { setPlaying(false); setPaused(false); goTo(i); }}>
                    {/* Under each tick (3a): its snapshot. */}
                    <span className="strata-tick-label" aria-hidden><span className="strata-tick-full">{tickLabels[i]}</span></span>
                  </button>
                );
              })}
              {/* After the dots, so a dot's index is its snapshot's; drawn under them. */}
              <div ref={fillRef} className="strata-track-fill" aria-hidden />
            </div>
          </div>
          {!phone && chipInput && (chipShown ? <TimelineChip input={chipInput} /> : (
            <div className="strata-hook">
              {since && since.up > 0 && (
                <>
                  <span className="strata-hook-figure">Median pay up ~{since.up}% since {since.year}</span>
                  {/* Prices over the same months (lib/cpi), on the line under it. */}
                  <span className="strata-hook-note">
                    {since.prices != null
                      ? `${since.likeForLike ? 'Like for like; p' : 'P'}rices up ~${since.prices}% · press Play`
                      : `${since.likeForLike ? 'Like for like · ' : ''}press Play to watch it move`}
                  </span>
                </>
              )}
            </div>
          ))}
          </div>
          {/* The snapshot, its people and median are the toolbar's count and the median's pin; said here only to a
              screen reader, as the step lands (not at every step of Play). */}
          <div className="visually-hidden strata-timeline-said" aria-live={playing ? 'off' : 'polite'}>
            {snapshotLabel} · {num(total)} people{median != null ? ` · median ${usd(median)}` : ''}
          </div>
        </div>
      )}

      {/* For a screen reader: what the graph shows, in a sentence, and its columns as a table ($10k at a time). */}
      <p id={summaryId} className="visually-hidden strata-summary">{summary}</p>
      {/* In a block of its own: a table takes no width or overflow, so on its own it would be as wide as it is. */}
      <div className="visually-hidden">
      <table className="strata-table">
        <caption>People by pay, $10k at a time{snapshotLabel ? `, ${snapshotLabel}` : ''}</caption>
        <thead>
          <tr><th scope="col">Pay</th><th scope="col">People</th>{bandKinds.map((k) => <th key={k} scope="col">{strata.names[k]}</th>)}</tr>
        </thead>
        <tbody>
          {bands.map((b) => (
            <tr key={b.label}><th scope="row">{b.label}</th><td>{num(b.n)}</td>{bandKinds.map((k) => <td key={k}>{num(b.byKind[k])}</td>)}</tr>
          ))}
        </tbody>
      </table>
      </div>
      <div className="visually-hidden" aria-live="polite">
        {found.length ? `${num(found.length)} ${found.length === 1 ? 'person' : 'people'} from the search marked on the graph` : ''}
      </div>
      <div className="visually-hidden" aria-live="polite">
        {filterStats
          ? filterStats.count
            ? `${num(filterStats.count)} ${filterStats.count === 1 ? 'person' : 'people'} in ${filterStats.name}, median ${usd(filterStats.median)}, ${vsCampus(filterStats.median, median)}.`
            : `No one on the graph is ${filterStats.name}.`
          : ''}
      </div>
    </div>
  );

  if (!full) return panel;
  return (
    <>
      <div ref={placeholderRef} className="hero-dist-placeholder" style={{ height: pageH }} aria-hidden />
      {createPortal(
        <div className="hero-full">
          <div ref={scrimRef} className="hero-full-scrim" aria-hidden onClick={closeFull} />
          <FocusTrap active>
            <div className="hero-full-frame">{panel}</div>
          </FocusTrap>
        </div>,
        document.body,
      )}
    </>
  );
}
