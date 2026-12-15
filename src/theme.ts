import { createTheme, type MantineColorsTuple } from '@mantine/core';

// ── Moss accent (the single app accent; the user's pick over marine teal, 2026-12-14). Each shade sits at the
// teal ramp's own OKLCH lightness, at the moss hue (148°), so every contrast the teal was measured for still
// holds: shade 7 is the brand, link and "this person" #296434 (7.1:1 on white, 5.9:1 on its pill ground), 6 the
// secondary #387D45 (white text 5.0:1, so dark mode's filled buttons), 0 and 1 the tint and pill grounds, and
// 4 and 5 dark mode's text and marks (7.7:1 and 5.3:1 on the dark card). Moss stays 11° of hue and a long step of
// lightness off the green of a rise (`up`), and a change always carries its sign, so the two never rest on hue. ──
const accent: MantineColorsTuple = [
  '#eff8f0', '#dceddd', '#c3dbc5', '#b1cbb3', '#88b38c',
  '#5e9866', '#387d45', '#296434', '#225a2d', '#184320',
];

// ── A person's colour in a chart: the marine teal the accent was before moss (the user's call, 2026-12-14). A rise is
// green, and a moss "this person" or same-school dot sat 2.5 ΔE from a rise's mark to a reader with protanopia or
// deuteranopia (direction.spec wants 20; no green accent clears it, olive included). The teal stands 34 to 44 off
// both. So the interface wears the moss and a chart draws people in teal: the person (shade 7 light, 5 dark), their
// same-school peers a step quieter, their line over time, their target, and a found name on the landing graph. Each
// chart-mark token in app.css (`--mark-self` and its family) reads this ramp. ──
const person: MantineColorsTuple = [
  '#edf7fb', '#d7ecf4', '#bcd9e3', '#a9c9d2', '#7eafbc',
  '#4f93a4', '#22778e', '#145f72', '#0a5567', '#073f4d',
];

// ── Success green: something done or in order (copied, in the tray, a data check passed). The same greens as
// `up`, a rise. (Shade 6 ≈ #15A36B, shade 0 ≈ #E7F6EE.) ──
const pos: MantineColorsTuple = [
  '#e7f6ee', '#d3efe0', '#a8dec3', '#79cda4', '#52bf8a',
  '#38b27d', '#15a36b', '#0c8a59', '#057247', '#005a37',
];

// ── Direction of change, one pair everywhere: up is green, down a deep red (the user's call, 2026-10-12,
// over the review's blue/orange). Every change also carries its sign or arrow, so the pair never rests on hue
// alone. Marks take up-6 and down-6 on the light card (3.2:1 and 4.7:1) and up-5 and down-4 on the dark one;
// words take --text-up and --text-down (app.css). ──
const up: MantineColorsTuple = [
  '#e7f6ee', '#d3efe0', '#a8dec3', '#79cda4', '#52bf8a',
  '#38b27d', '#15a36b', '#0c8a59', '#057247', '#005a37',
];
const down: MantineColorsTuple = [
  '#fdf0ec', '#fadbd2', '#f3b6a5', '#ec8f76', '#e4704f',
  '#d85a36', '#c64a22', '#b3400d', '#93340b', '#732808',
];

// Moss accent (deliberately NOT UW Badger red — this is a personal tool), green/red direction,
// cool-grey neutrals, rounded cards, soft shadows, Hanken Grotesk type.
export const theme = createTheme({
  colors: { accent, person, pos, up, down },
  primaryColor: 'accent',
  // The app's ink (app.css `--mantine-color-text`), for anything that asks Mantine for "black".
  black: '#16191d',
  primaryShade: { light: 7, dark: 6 },
  defaultRadius: 'sm', // controls (buttons, inputs, chips) — cards opt up to `lg` below
  // Pick readable (dark) text automatically on light-luminance filled badges (e.g. an orange "CAUTION").
  autoContrast: true,
  luminanceThreshold: 0.45,
  // 'Hanken Fallback' is a metric-overridden alias for the local system face (see the @font-face
  // block in styles/app.css). It sits between the webfont and the raw system stack so the pre-swap
  // paint already has Hanken's advance widths — without it, `font-display: swap` re-lays-out every
  // label the moment the font arrives, which is exactly what broke PeerRangeBar's measured label
  // stagger once before.
  fontFamily: "'Hanken Grotesk', 'Hanken Fallback', 'Hanken Fallback Alt', system-ui, -apple-system, Segoe UI, Roboto, sans-serif",
  // A metadata voice for machine strings: snapshot ids, column names, file names, ingestion counts.
  // Mantine's `<Code>` was already resolving *some* mono stack here — its own default — so this is
  // less about introducing monospace than about the app owning the choice and being able to apply it
  // outside `<Code>` (see `.mono` in app.css). Platform stack, so no font file to download and
  // nothing for the `font-src 'self' data:` CSP (vite.config.ts) to block.
  //
  // Deliberately NOT used for money. PeerRangeBar measures live label geometry with `offsetWidth` to
  // stagger colliding quartile labels, and the @font-face metric-override block in app.css exists to
  // keep that measurement stable across the webfont swap. Changing the face under a measured label is
  // the bug fixed in 17045d0.
  fontFamilyMonospace: "ui-monospace, 'SF Mono', SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace",
  headings: {
    fontFamily: "'Hanken Grotesk', 'Hanken Fallback', 'Hanken Fallback Alt', system-ui, sans-serif",
    fontWeight: '700',
    // One heading ramp for the whole app. PageHeader, Person, and School each used to carry their own
    // inline `clamp()` on their h1 — three copies of the same intent that could drift apart. h1/h2 stay
    // fluid (they set the page's tone and need to ease down on a phone); h3/h4 are fixed, because they
    // label cards and sections whose own widths are already responsive. Letter-spacing rides along in
    // app.css, keyed off Title's data-order, since Mantine's `sizes` has no slot for it.
    //
    // On the type scale (fontSizes below): h1 is the 40px page title, easing down on a phone; h2 the 24px
    // section step (the Data page's zones), fixed; h3 and h4 the 18px title step, as a card title is
    // (CardTitle). h2 ran to 28px and h3/h4 at 20 and 17 — three sizes the rest of the app never used.
    sizes: {
      h1: { fontSize: 'clamp(1.75rem, 3vw, 2.5rem)', lineHeight: '1.15' },
      h2: { fontSize: '1.5rem', lineHeight: '1.25' },
      h3: { fontSize: '1.125rem', lineHeight: '1.3' },
      h4: { fontSize: '1.125rem', lineHeight: '1.35' },
      // The card-title step. Seventy-seven cards across the app labelled themselves with a
      // `<Text size="sm" fw={600}>` — a styled span, not a heading — because the ramp stopped at h4
      // and nothing on it was the right size for a card. `CardTitle` renders here instead.
      h5: { fontSize: '0.9375rem', lineHeight: '1.35' },
    },
  },
  // The measured landing page ran 48 → 22 → 18 → 16 → 14 → 12px on nineteen elements → 11 → 10: nine
  // sizes with no reading register, so body copy, captions and footnotes all shared 12px. Two changes
  // fix that without touching the heading ramp. `xs` moves off Mantine's 12px so `size="xs"` — the
  // app's most-used size by a wide margin — becomes a caption size rather than the default body size.
  // `xxs` (11px) stays the floor: eyebrows and dense labels only.
  //
  // One scale now, seven sizes app-wide (2026-09-29): 40 page title (the heading ramp), 24 key figures
  // (`xl`, StatCard), 18 card titles and page descriptions (`lg`, CardTitle), 15 body (`sm` and `md` —
  // the page ran 14 and 16 side by side, which read as two voices for one kind of text), 13 secondary
  // (`xs`), 12 chart text (CHART_FONT in lib/chartStyle), 11 small labels (`xxs`). e2e/typescale.spec
  // fails on any rendered size outside it.
  fontSizes: { xxs: '0.6875rem', xs: '0.8125rem', sm: '0.9375rem', md: '0.9375rem', lg: '1.125rem', xl: '1.5rem' },
  // One line height for body text. `sm` and `md` are both the 15px body, but Mantine gave `sm` 1.45 and
  // `md` 1.55, so paragraphs side by side on one page read at two spacings.
  lineHeights: { sm: '1.55' },
  // A shadow means "this is floating above the page" — nothing else. Cards are already bordered (86
  // `withBorder` call sites), so the old soft 30px-blur `sm` was piling elevation on top of a border
  // that was already doing the separating, which is most of what made the app read as soft.
  //
  // `sm` is a near-nothing hairline. The brief's bordered cards were its last callers: a card that is not
  // floating carries no shadow (P5).
  shadows: {
    sm: '0 1px 2px rgba(16, 24, 32, .04)',
    md: '0 4px 12px rgba(16, 24, 32, .10)', // dropdowns, tooltips, popovers
    lg: '0 8px 32px rgba(16, 24, 32, .14)', // the selection tray, back-to-top
  },
  // Five real steps, and every one of them used. Two of these were previously Mantine's untouched
  // defaults doing the wrong job: `xs` was 2px (a corner you cannot see) and `xl` was 32px, which only
  // *looked* round because all twelve of its call sites are small circles and pills — an ActionIcon,
  // a ThemeIcon, the selection tray, the tray chips. `xl` is now an actual pill, which is what every
  // one of those sites meant.
  //
  // The card corner drops 16 -> 10. `md` stops being an alias of `lg`, so a control inside a card is
  // now visibly a smaller radius than the card, rather than the same one.
  //
  // Four corners since the person-page redesign: 6 for what is small (a chip, a tooltip, a dropdown's option,
  // a check box), 10 for a control or a panel inside a card (`md` the same step, for the panels that ask for
  // it), 14 for a card, and the pill. The redesign drew 14, 12, 10, 8, 7, 6 and 5; each folds to its nearest.
  radius: { xs: '6px', sm: '10px', md: '10px', lg: '14px', xl: '999px' },
  // Compact (the user's pick, 2026-12-14): every gap, margin and padding that names a step is about a fifth tighter
  // than Mantine's 10/12/16/20/32, in one place, so the whole app tightens by one rule. Type sizes are untouched.
  spacing: { xs: '0.5rem', sm: '0.625rem', md: '0.75rem', lg: '1rem', xl: '1.5rem' },
  components: {
    Card: { defaultProps: { radius: 'lg', withBorder: true, padding: 'lg' } },
    // One table look everywhere: a hairline between rows (no zebra: a stripe read as a mark, and a row's own
    // shading — the subject's, a noted one — had to compete with it), the pointer's grey under a row, and
    // compact row spacing (8px, the density pick). The rules and the head's ground are app.css's.
    Table: { defaultProps: { striped: false, highlightOnHover: true, verticalSpacing: 'xs' } },
    // Badges read as sentence case by default (the app's convention); a true status label that should
    // shout re-adds tt="uppercase" explicitly at the call site.
    Badge: { defaultProps: { tt: 'none' } },
    // Inline text links must be visually distinguishable without relying on color alone (WCAG
    // 1.4.1) — hover-only underlining fails that for any link sitting in a sentence. Card-wrapper
    // anchors (the whole card is the link) opt out explicitly with underline="never" at the call site.
    Anchor: { defaultProps: { underline: 'always' } },
    // A field's help text under the field, not between its label and it: above, it pushed that one label
    // higher than the labels beside it, so a row of fields (Screening's scope, the Raises filters) stood
    // out of line. Every input reads label, field, help, error.
    InputWrapper: { defaultProps: { inputWrapperOrder: ['label', 'input', 'description', 'error'] } },
    // A control's corner (sm), as buttons and fields have: Mantine's own was 8, and Reports' a pill.
    SegmentedControl: { defaultProps: { radius: 'sm' } },
    // Small things take the small corner: a tooltip is a label, not a control, and a 20px box at a control's
    // 10px is a circle.
    Tooltip: { defaultProps: { radius: 'xs' } },
    Checkbox: { defaultProps: { radius: 'xs' } },
  },
});

// Semantic accents used by charts/badges. A change's direction is `up` (green) or `down` (deep red), always with
// its sign: a magnitude or a category takes the accent or a neutral (G11). Caution is orange; an error or a
// broken rule is red; success is green too.
export const SEMANTIC = { up: 'up', warn: 'orange', down: 'down', neutral: 'gray' } as const;
