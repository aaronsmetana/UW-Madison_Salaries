import { test, expect, type Page } from '@playwright/test';
import { oracle } from './oracle';
import { CPI, prices } from './cpi';

/**
 * Prices beside pay, one rule on every page (lib/cpi): wherever the site states how pay changed between two
 * snapshots, it states how U.S. consumer prices (CPI-U) changed between the same two months, each snapshot's own
 * month. A pay line over time is drawn with the line that kept pace with them; there is no "2026 $" switch. The
 * index is e2e/cpi's twin of BLS's figures.
 */
const chg = (d: number) => (Math.abs(d) < 0.0005 ? '0%' : `${d > 0 ? '+' : '−'}${(Math.abs(d) * 100).toFixed(1)}%`);
const money = (t: string) => Number(t.replace(/[^\d.]/g, ''));

async function snaps() {
  return oracle<{ id: string; lbl: string; d: string }>(
    `SELECT snapshot_id id, any_value(snapshot_label) lbl, CAST(any_value(snapshot_date) AS VARCHAR) d FROM $SAL GROUP BY 1 ORDER BY d, id LIKE '%-post'`
  );
}
/** A chart's data, from the table every chart keeps for a screen reader (ChartData), by its caption. */
async function chartTable(page: Page, caption: string) {
  const table = page.locator('table', { has: page.locator('caption', { hasText: caption }) }).first();
  await expect(table).toBeAttached({ timeout: 60_000 });
  return table.evaluate((t) => ({
    head: [...t.querySelectorAll('thead th')].map((th) => th.textContent!.trim()),
    rows: [...t.querySelectorAll('tbody tr')].map((tr) => [...tr.querySelectorAll('td, th')].map((c) => c.textContent!.trim())),
  }));
}
const AARON = 'aaronsmetana|2014-10-15';

test('every snapshot has a price index for its month', async () => {
  for (const s of await snaps()) expect(CPI[s.d.slice(0, 7)], `${s.lbl}: no CPI-U for ${s.d.slice(0, 7)} — add it to lib/cpi and here`).toBeGreaterThan(250);
});

/** The bin a raise of `r` is drawn in (lib/raiseBuckets): as printed, to a tenth of a percent; "+3%" holds 2.1–3.0%. */
const bin = (r: number) => {
  const printed = Math.sign(r) * Math.floor(Math.abs(r) * 1000 + 0.5) / 10;
  return Math.abs(r) < 0.0005 ? 0 : printed > 0 ? Math.ceil(printed - 1e-9) : Math.floor(printed + 1e-9);
};

/**
 * The Raises page's usual raise and prices over the same months, in its table and on its chart: the prices line at
 * its bin, and its word beside the usual raise's, neither over the other; in one bin, one line says both. The latest
 * pair (a 2% pay plan step against prices up 2.0%: one bin) and the one before (no plan step: 0% against +1.7%).
 */
for (const back of [0, 1]) {
  test(`the Raises page sets the usual raise against prices over the same months (pair ${back + 1} from the latest)`, async ({ page }) => {
    const all = await snaps();
    const [a, b] = all.slice(-2 - back, all.length - back);
    const p = prices(a.d, b.d);
    await page.goto(`./raises?from=${a.id}&to=${b.id}`);
    const row = page.locator('.raise-usual-prices');
    await expect(row).toBeVisible({ timeout: 60_000 });
    await expect(row).toContainText(`Prices${chg(p)}`);
    const card = page.locator('.raise-review-dist');
    await expect(card.locator('.recharts-bar-rectangle').first()).toBeAttached();
    await expect(card.locator('.raise-prices-note')).toHaveText(` Prices rose ${(p * 100).toFixed(1)}% over the same months.`);
    const usual = Number(await page.locator('.raise-usual').getAttribute('data-usual-campus'));
    const bins = (await card.getAttribute('data-raise-bins'))!.split(',').map(Number);
    const geo = await card.evaluate((c) => {
      const grid = c.querySelector('.recharts-cartesian-grid-horizontal line')!;
      const x = (sel: string) => { const l = c.querySelector(`${sel} line`); return l ? Number(l.getAttribute('x1')) : null; };
      const box = (sel: string) => { const e = c.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return { l: r.left, r: r.right, text: e.textContent }; };
      const onPage = (sel: string) => c.querySelector(`${sel} line`)?.getBoundingClientRect().left ?? null;
      return { left: Number(grid.getAttribute('x1')), right: Number(grid.getAttribute('x2')), prices: x('.raise-prices-line'), mark: x('.raise-marker-line'),
        priceLabel: box('.raise-prices-label'), markLabel: box('.raise-marker-label'), pricesAt: onPage('.raise-prices-line'), markAt: onPage('.raise-marker-line') };
    });
    const band = (geo.right - geo.left) / bins.length;
    const at = (r: number) => geo.left + (bins.indexOf(bin(r)) + 0.5) * band;
    expect(Math.abs(geo.mark! - at(usual)), 'the usual raise is not at its bin').toBeLessThanOrEqual(1);
    if (bin(p) === bin(usual)) {
      expect(geo.prices, 'two lines in one bin').toBeNull();
      expect(geo.markLabel!.text).toBe('usual · prices');
    } else {
      expect(Math.abs(geo.prices! - at(p)), 'the prices line is not at its bin').toBeLessThanOrEqual(1);
      expect(geo.priceLabel!.text).toBe('prices');
      expect(geo.priceLabel!.l >= geo.markLabel!.r - 0.5 || geo.markLabel!.l >= geo.priceLabel!.r - 0.5, 'the two words overlap').toBe(true);
      // Each word on its own line's far side from the other's, so even a bin apart they never meet.
      const [right, left] = p > usual ? [geo.priceLabel!, geo.markLabel!] : [geo.markLabel!, geo.priceLabel!];
      const [rightAt, leftAt] = p > usual ? [geo.pricesAt!, geo.markAt!] : [geo.markAt!, geo.pricesAt!];
      expect(right.l, 'the right-hand word is not right of its line').toBeGreaterThanOrEqual(rightAt);
      expect(left.r, 'the left-hand word is not left of its line').toBeLessThanOrEqual(leftAt + 0.5);
    }
  });
}

test("Divisions: the growth tile, Changes' median raise and its chart give prices over the period's months", async ({ page }) => {
  const all = await snaps();
  const latest = all[all.length - 1], before = all[all.length - 2];
  await page.goto('./divisions');
  const tile = page.locator('.stat-cell', { hasText: 'Median pay growth' }).first();
  await expect(tile.locator('.growth-prices')).toHaveText(` · prices ${chg(prices(before.d, latest.d))}`, { timeout: 60_000 });
  // A period across years: its own months, not the years' averages.
  const start = all.find((s) => s.id.endsWith('-post'))!;
  await page.goto(`./divisions?from=${start.id}`);
  await expect(tile.locator('.growth-prices')).toHaveText(` · prices ${chg(prices(start.d, latest.d))}`, { timeout: 60_000 });
  await expect(page.getByText(/after inflation|before inflation/)).toHaveCount(0);
  await page.goto('./divisions?tab=changes');
  await expect(page.locator('.changes-prices')).toHaveText(`prices ${chg(prices(before.d, latest.d))}, same months`, { timeout: 60_000 });
  await expect(page.locator('.raise-dist-card .raise-prices-note')).toContainText(`Prices rose ${(prices(before.d, latest.d) * 100).toFixed(1)}%`);
});

test("Divisions › Trends draws the median that kept pace with prices from its first snapshot, and has no dollars switch", async ({ page }) => {
  await page.goto('./divisions?tab=trends');
  await expect(page.locator('.trend-period')).toHaveCount(1, { timeout: 60_000 });
  await expect(page.locator('.trend-prices path.recharts-curve')).toHaveCount(1);
  await expect(page.getByText('kept pace with prices', { exact: true })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^\d{4} \$$/ })).toHaveCount(0);
  await expect(page.getByText('Nominal', { exact: true })).toHaveCount(0);
  const t = await chartTable(page, 'headcount & renewable staff over time');
  const med = t.head.findIndex((h) => /^Median/.test(h)), kept = t.head.indexOf('Kept pace with prices');
  expect(kept).toBeGreaterThan(0);
  const all = await snaps();
  const at = (lbl: string) => all.find((s) => s.lbl === lbl)!.d;
  const [first, last] = [t.rows[0], t.rows[t.rows.length - 1]];
  const want = money(first[med]) * (1 + prices(at(first[0]), at(last[0])));
  expect(Math.abs(money(last[kept]) - want), `kept pace ${last[kept]}, want ${Math.round(want)}`).toBeLessThanOrEqual(1);
});

test("a person's growth is set against typical raises and prices, and their pay line against the pay that kept pace", async ({ page }) => {
  const mine = await oracle<{ d: string }>(`SELECT DISTINCT CAST(snapshot_date AS VARCHAR) d FROM $SAL WHERE person_key = '${AARON}' ORDER BY 1`);
  const p = prices(mine[0].d, mine[mine.length - 1].d);
  await page.goto(`./person/${encodeURIComponent(AARON)}`);
  const bars = page.locator('.person-figures .growth-bar-row');
  await expect(bars).toHaveCount(3, { timeout: 60_000 });
  await expect(bars.nth(2)).toHaveAttribute('data-kind', 'prices');
  await expect(bars.nth(2).locator('.growth-bar-value')).toHaveText(chg(p));
  await expect(page.locator('.growth-prices')).toHaveText('Prices: U.S. consumer prices, the same months');
  await page.goto(`./person/${encodeURIComponent(AARON)}?tab=trends`);
  await expect(page.locator('.person-trend .trend-prices path.recharts-curve')).toHaveCount(1, { timeout: 60_000 });
  await expect(page.getByText(/^Kept pace with prices since /)).toBeVisible();
  await expect(page.getByRole('radio', { name: /^\d{4} \$$/ })).toHaveCount(0);
  const t = await chartTable(page, 'Pay over time');
  const pay = t.head.indexOf('Actual pay'), kept = t.head.indexOf('Actual pay that kept pace with prices');
  const [first, last] = [t.rows[0], t.rows[t.rows.length - 1]];
  expect(Math.abs(money(last[kept]) - money(first[pay]) * (1 + p))).toBeLessThanOrEqual(1);
});

test("a 9-month member's kept-pace line carries Sep 2025's ×11/9, as their pay does", async ({ page }) => {
  const [who] = await oracle<{ pk: string }>(
    `WITH p AS (SELECT person_key, snapshot_id, any_value(lower(trim(comp_basis))) b, count(*) n FROM $SAL WHERE salary > 0 GROUP BY 1, 2)
     SELECT person_key pk FROM p GROUP BY 1
     HAVING count(*) FILTER (WHERE snapshot_id = '2025-04' AND b = 'academic' AND n = 1) = 1
        AND count(*) FILTER (WHERE snapshot_id = '2025-09' AND b = '9 month' AND n = 1) = 1
        AND count(*) FILTER (WHERE n > 1) = 0 AND count(*) >= 8
     ORDER BY 1 LIMIT 1`
  );
  expect(who, 'a 9-month member across Sep 2025').toBeTruthy();
  const mine = await oracle<{ d: string }>(`SELECT DISTINCT CAST(snapshot_date AS VARCHAR) d FROM $SAL WHERE person_key = '${who.pk}' ORDER BY 1`);
  await page.goto(`./person/${encodeURIComponent(who.pk)}?tab=trends`);
  await expect(page.locator('.person-trend .trend-prices path.recharts-curve').first()).toBeAttached({ timeout: 60_000 });
  const t = await chartTable(page, 'Pay over time');
  const pay = t.head.indexOf('Actual pay'), kept = t.head.indexOf('Actual pay that kept pace with prices');
  const [first, last] = [t.rows[0], t.rows[t.rows.length - 1]];
  const want = money(first[pay]) * (1 + prices(mine[0].d, mine[mine.length - 1].d)) * (11 / 9);
  expect(Math.abs(money(last[kept]) - want), `kept pace ${last[kept]}, want ${Math.round(want)}`).toBeLessThanOrEqual(1);
});

test('Compare says how far prices rose over the span it draws, and has no dollars switch', async ({ page }) => {
  const sel = ['p', encodeURIComponent(AARON), encodeURIComponent('Aaron Smetana')].join(',');
  await page.goto(`./compare?${new URLSearchParams({ sel })}`);
  const note = page.locator('.cmp-prices');
  await expect(note).toBeVisible({ timeout: 60_000 });
  // Named by month ("Nov 2021"), the month the index is read at, not by a TTC twin's label.
  const all = await snaps();
  const month = (d: string) => new Date(`${d.slice(0, 7)}-15T12:00:00Z`).toLocaleDateString('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' });
  const mine = await oracle<{ d: string }>(`SELECT DISTINCT CAST(snapshot_date AS VARCHAR) d FROM $SAL WHERE person_key = '${AARON}' ORDER BY 1`);
  const [a, b] = [mine[0].d, mine[mine.length - 1].d];
  expect(all.length).toBeGreaterThan(1);
  await expect(note).toHaveText(` Prices rose ${(prices(a, b) * 100).toFixed(1)}% from ${month(a)} to ${month(b)} (U.S. CPI-U).`);
  await expect(page.getByRole('radio', { name: /^\d{4} \$$/ })).toHaveCount(0);
});
