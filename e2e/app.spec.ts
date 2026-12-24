import { expect, test, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';

const catalog = JSON.parse(readFileSync('public/data/catalog.json', 'utf8'));
const find = (year: number, season: string) => catalog.periods.find((p: any) => p.year === year && p.season === season);
const show = (v: number, d = 1) => v.toFixed(d).replace('-', '−');

function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => m.type() === 'error' && !/openfreemap|Failed to load resource/.test(m.text()) && errors.push(m.text()));
  return errors;
}
async function save(page: Page, click: () => Promise<void>) {
  const [d] = await Promise.all([page.waitForEvent('download'), click()]);
  return { name: d.suggestedFilename(), body: readFileSync((await d.path())!) };
}

const PAGES = [['/', 'Sunyani surface heat overview'], ['/map', 'Interactive heat map'], ['/seasonal', 'Seasonal analysis'], ['/growth', 'Urban growth'], ['/vegetation', 'Vegetation watch'], ['/analytics', 'Climate analytics'], ['/reports', 'Reports'], ['/methods', 'Data and methods']];
for (const [path, title] of PAGES) {
  test(`${path} renders on desktop and phone without errors or sideways scroll`, async ({ page }) => {
    const errors = watchErrors(page);
    for (const size of [{ width: 1440, height: 900 }, { width: 375, height: 800 }]) {
      await page.setViewportSize(size);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeAttached();
      await expect(page.getByText(/^Loading/)).toHaveCount(0, { timeout: 25_000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
      for (const canvas of await page.locator('.maplibregl-canvas').all()) {
        // A map must have real size and show many colours, not a blank panel.
        await expect.poll(() => canvas.evaluate((c: HTMLCanvasElement) => {
          const t = document.createElement('canvas');
          t.width = t.height = 64;
          const g = t.getContext('2d')!;
          g.drawImage(c, 0, 0, 64, 64);
          return c.clientHeight < 200 ? 0 : new Set(new Uint32Array(g.getImageData(0, 0, 64, 64).data.buffer)).size;
        }), { timeout: 15_000 }).toBeGreaterThan(20);
      }
      await page.screenshot({ path: `test-results/shots/${path.slice(1) || 'overview'}-${size.width}.png`, fullPage: true });
    }
    expect(errors).toEqual([]);
  });
}

test('overview shows catalog values and follows the period picker', async ({ page }) => {
  const p = find(2025, 'dry');
  await page.goto('/?year=2025&season=dry');
  await expect(page.getByText(`${show(p.stats.lst.mean)} °C`).first()).toBeVisible();
  await page.getByText('Wet, Apr–Jun').click();
  await expect(page).toHaveURL(/season=wet/);
  await page.getByRole('link', { name: 'Climate analytics' }).click();
  await expect(page).toHaveURL(/analytics\?year=2025&season=wet/);
});

test('an unavailable period shows no numbers', async ({ page }) => {
  const p = catalog.periods.find((x: any) => x.status === 'unavailable');
  await page.goto(`/?year=${p.year}&season=${p.season}`);
  await expect(page.locator('[data-testid=figures] dd', { hasText: 'Unavailable' })).not.toHaveCount(0);
  await expect(page.getByText(/No reliable data for/).first()).toBeVisible();
  await expect(page.getByTestId('figures')).not.toContainText('°C');
});

test('clicking the map reads real pixel values', async ({ page }) => {
  await page.goto('/map?year=2025&season=dry');
  await expect(page.getByText(/^Loading/)).toHaveCount(0);
  await page.getByLabel(/Find a place/).fill('7.33, -2.33');
  await page.keyboard.press('Enter');
  const panel = page.getByRole('region', { name: 'Location details' });
  await expect(panel).toContainText('Surface temperature');
  await expect(panel).toContainText(/\d+\.\d\s°C/);
  await expect(panel).toContainText('Built-up areas');
  await expect(panel).toContainText(`Mean ${show(find(2025, 'dry').stats.lst.mean)} °C`);
  await page.locator('.maplibregl-canvas').click({ position: { x: 700, y: 200 } });
  await expect(panel).not.toContainText('7.33000');
  await page.getByLabel(/Find a place/).fill('5.6, -0.2');
  await page.keyboard.press('Enter');
  await expect(panel).toContainText('outside Sunyani Municipality');
});

test('map layers, visibility, search and export work', async ({ page }) => {
  await page.goto('/map?year=2025&season=dry');
  const layer = page.getByLabel('Map layer');
  for (const v of ['ndvi', 'ndbi', 'lulc', 'persistence', 'reference', 'lst']) {
    await layer.selectOption(v);
    await expect(page).toHaveURL(new RegExp(`layer=${v}`));
    await expect(page.getByText(/^Loading/)).toHaveCount(0);
    await expect(page.getByRole('alert')).toHaveCount(0);
  }
  const png = await save(page, () => page.getByRole('button', { name: 'Download map (PNG)' }).click());
  expect(png.body.subarray(1, 4).toString()).toBe('PNG');
  expect(png.body.length).toBeGreaterThan(50_000);
  await page.getByRole('checkbox', { name: 'Land surface temperature' }).uncheck();
  await expect(page.getByRole('button', { name: 'Download map (PNG)' })).toBeDisabled();
  await page.getByLabel(/Find a place/).fill('abes');
  await page.getByRole('button', { name: 'Abesim', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Location details' })).toBeVisible();
  await page.getByLabel(/Find a place/).fill('zzz');
  await expect(page.getByText('No match in the municipality')).toBeVisible();
});

test('seasonal difference equals wet minus dry', async ({ page }) => {
  const both = catalog.land_cover.map((l: any) => l.year).find((y: number) => find(y, 'dry').status === 'ok' && find(y, 'wet').status === 'ok');
  await page.goto(`/seasonal?year=${both}`);
  const values = page.getByTestId('paired').locator('dd');
  const n = async (i: number) => parseFloat((await values.nth(i).innerText()).replace('−', '-'));
  await expect(values).toHaveCount(6);
  expect(await n(2)).toBeCloseTo((await n(1)) - (await n(0)), 1);
});

test('reports: PDF, CSV and GeoTIFF downloads are valid', async ({ page }) => {
  await page.goto('/reports?year=2025&season=dry');
  const pdf = await save(page, () => page.getByRole('button', { name: 'Download PDF report' }).click());
  expect(pdf.name).toBe('heat-watch-report-2025-dry.pdf');
  expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
  const { mkdirSync, writeFileSync } = await import('node:fs');
  mkdirSync('test-results/shots', { recursive: true });
  writeFileSync('test-results/shots/report.pdf', pdf.body);
  const csv = (await save(page, () => page.getByRole('button', { name: 'Download Period statistics as CSV' }).click())).body.toString();
  expect(csv.trim().split('\r\n')).toHaveLength(27);
  expect(csv).toContain(String(find(2025, 'dry').stats.lst.mean));
  const tif = await save(page, () => page.getByRole('link', { name: /Download Land surface temperature/ }).click());
  expect(['II', 'MM']).toContain(tif.body.subarray(0, 2).toString());
});

test('chart exports and table view work', async ({ page }) => {
  await page.goto('/analytics?year=2025&season=dry');
  const png = await save(page, () => page.getByRole('button', { name: /Download LST versus NDVI.* PNG/ }).click());
  expect(png.body.length).toBeGreaterThan(20_000);
  const { mkdirSync, writeFileSync } = await import('node:fs');
  mkdirSync('test-results/shots', { recursive: true });
  writeFileSync('test-results/shots/chart.png', png.body);
  await page.getByRole('button', { name: 'Table' }).first().click();
  await expect(page.getByRole('table').first()).toBeVisible();
});

test('a missing dataset and a failed layer are reported, with retry', async ({ page }) => {
  await page.route('**/data/catalog.json', (r) => r.fulfill({ status: 500 }));
  await page.goto('/');
  await expect(page.getByRole('alert')).toContainText('Satellite data unavailable');
  await page.unroute('**/data/catalog.json');
  await page.route('**/rasters/2025-dry-lst.tif', (r) => r.fulfill({ status: 404 }));
  await page.getByRole('button', { name: 'Try again' }).click();
  await page.goto('/map?year=2025&season=dry');
  await expect(page.getByRole('alert')).toContainText('did not load');
  await page.unroute('**/rasters/2025-dry-lst.tif');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('demonstration data is always labelled', async ({ page }) => {
  await page.route('**/data/catalog.json', (r) => r.fulfill({ json: { ...catalog, kind: 'demonstration' } }));
  for (const path of ['/', '/map', '/reports']) {
    await page.goto(path);
    await expect(page.getByRole('note')).toContainText('not satellite observations');
  }
});

test('the analysis works when the basemap is unreachable', async ({ page }) => {
  await page.route('**/tiles.openfreemap.org/**', (r) => r.abort());
  await page.goto('/map?year=2025&season=dry');
  await expect(page.getByText('Street basemap unreachable')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Download map (PNG)' })).toBeEnabled();
});

test('phone menu opens and navigates', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Open menu' }).click();
  await page.getByRole('link', { name: 'Reports' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Reports' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Open menu' })).toBeVisible();
});
