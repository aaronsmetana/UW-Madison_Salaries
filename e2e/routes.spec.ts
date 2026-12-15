import { readFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';

/**
 * The routes are named as the navigation names them (G1): Titles at /titles, Divisions at /divisions with its
 * Retention tab at ?tab=retention, the raise case at /raise-case. A shared link from before goes to the new
 * address, query and all, so no bookmark breaks.
 */
for (const [from, to] of [
  ['./paycheck?code=FA020', /\/titles\?code=FA020$/],
  ['./explore?tab=cohorts&school=School+of+Pharmacy', /\/divisions\?tab=retention&school=School\+of\+Pharmacy$/],
  ['./explore', /\/divisions$/],
  ['./reports?type=comparison', /\/raise-case\?type=comparison$/],
  ['./title/FA020', /\/titles\?code=FA020$/],
] as const) {
  test(`an old address goes to its new one: ${from}`, async ({ page }) => {
    await page.goto(from);
    await expect(page).toHaveURL(to, { timeout: 30_000 });
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 60_000 });
  });
}

test("each place's address and heading are its name in the navigation", async ({ page }) => {
  for (const [name, path] of [['Titles', '/titles'], ['Divisions', '/divisions'], ['Raise case', '/raise-case']] as const) {
    await page.goto('./');
    await page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name, exact: true }).click();
    await expect(page).toHaveURL(new RegExp(`${path}(\\?|$)`));
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name, { timeout: 60_000 });
  }
});

/**
 * A page's own address answers 200 (vite.config.ts `pageCopies`). GitHub Pages has no rewrite rule, so an address with
 * no file behind it is answered by 404.html and a redirect: the sitemap's pages read as missing to a search engine. Every
 * page in the sitemap and every place in the navigation has a file under its name — index.html, naming its own page.
 * Read from dist/, because the preview server answers every address with index.html and cannot tell.
 */
test('each page in the sitemap and the navigation is served from its own file', async ({ page }) => {
  const dist = new URL('../dist/', import.meta.url);
  const read = (file: string) => readFileSync(new URL(file, dist), 'utf8');
  const canonical = (html: string) => /<link rel="canonical" href="([^"]+)"/.exec(html)?.[1];
  // The head's page names are all a copy changes: the scripts and styles are the same build's.
  const body = (html: string) => html.replace(/<title>[^<]*|(canonical" href|og:url" content|og:title" content|twitter:title" content)="[^"]*"/g, '');
  const index = read('index.html');
  const home = canonical(index)!;
  // What GitHub Pages serves for an address: a folder's index.html, else the file of that name.
  const fileFor = (path: string) => (path === '' || path.endsWith('/') ? `${path}index.html` : `${path}.html`);

  const sitemap = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  expect(sitemap.length).toBeGreaterThan(1);
  for (const url of sitemap) {
    expect(url.startsWith(home), `${url} is on the site`).toBe(true);
    const file = fileFor(url.slice(home.length));
    const html = read(file);
    expect(canonical(html), `${file} names its own page`).toBe(url);
    expect(body(html), `${file} is index.html`).toBe(body(index));
  }

  await page.goto('./');
  const nav = page.getByRole('navigation', { name: 'Main' }).getByRole('link');
  await expect(nav.first()).toBeAttached({ timeout: 60_000 });
  const paths = await nav.evaluateAll((links) => links.map((a) => new URL((a as HTMLAnchorElement).href).pathname));
  expect(paths.length).toBeGreaterThan(3);
  for (const path of paths) {
    const file = fileFor(path.replace(/^\/UW-Madison_Salaries\//, ''));
    expect(body(read(file)), `${path} is served from ${file}`).toBe(body(index));
  }
});
