import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import * as XLSX from 'xlsx';

test.beforeEach(async ({ page }) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()); });
  page.runtimeErrors = errors;
  await page.goto('/');
});

test.afterEach(async ({ page }) => {
  expect(page.runtimeErrors).toEqual([]);
});

async function loadRows(page) {
  const csv = ['Label,Amount,Region', ...Array.from({ length: 130 }, (_, index) => `Row ${String(index + 1).padStart(3, '0')},${130 - index},${index % 2 ? 'North' : 'South'}`)].join('\n');
  await page.locator('#fileInput').setInputFiles({ name: 'sales.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.locator('#dataGridBody tr')).toHaveCount(50);
}

test('searches and sorts the full dataset; row count and pagination stay correct', async ({ page }) => {
  await loadRows(page);
  await page.locator('#btnNextPage').click();
  await expect(page.locator('#pageIndicator')).toHaveText('Page 2 / 3');
  await page.locator('#dataSearchInput').fill('Row 130');
  await expect(page.locator('#dataGridBody tr')).toHaveCount(1);
  await expect(page.locator('#dataGridBody')).toContainText('Row 130');
  await expect(page.locator('#pageIndicator')).toHaveText('Page 1 / 1');
  await page.locator('#dataSearchInput').fill('');
  await page.getByRole('button', { name: 'Sort Amount ascending', exact: true }).click();
  await expect(page.locator('#dataGridBody tr').first()).toContainText('Row 130');
  await expect(page.locator('#dataGridHead th[aria-sort="ascending"]')).toContainText('Amount');
  await page.locator('#pageSizeSelect').selectOption('25');
  await expect(page.locator('#dataGridBody tr')).toHaveCount(25);
  await page.locator('#dataSearchInput').fill('no-match-xyz');
  await expect(page.locator('.grid-empty')).toContainText('No rows match');
  await expect(page.locator('#btnNextPage')).toBeDisabled();
});

test('scrolls rows within the table while keeping header and footer visible', async ({ page }) => {
  await loadRows(page);
  await page.locator('#pageSizeSelect').selectOption('100');
  const viewport = page.locator('#viewData .table-wrap');
  await viewport.evaluate(element => { element.scrollTop = 1500; element.scrollLeft = 120; });
  const geometry = await page.evaluate(() => {
    const rect = selector => document.querySelector(selector).getBoundingClientRect().toJSON();
    return { wrap: rect('#viewData .table-wrap'), header: rect('#dataGridHead th'), footer: rect('#viewData .table-footer'), topbar: rect('.topbar'), width: document.documentElement.clientWidth, scrollWidth: document.documentElement.scrollWidth, height: innerHeight };
  });
  expect(geometry.wrap.height).toBeGreaterThan(80);
  expect(Math.abs(geometry.header.top - geometry.wrap.top)).toBeLessThan(2);
  expect(geometry.footer.top).toBeGreaterThanOrEqual(geometry.wrap.bottom - 2);
  expect(geometry.footer.bottom).toBeLessThan(geometry.height);
  expect(geometry.topbar.top).toBe(0);
  expect(geometry.scrollWidth).toBeLessThanOrEqual(geometry.width);
  await expect(page.locator('#dataGridBody tr')).toHaveCount(100);
});

test('query previews paginate and transformation steps remain reachable', async ({ page }) => {
  await loadRows(page);
  await page.locator('[data-view="transform"]').click();
  await expect(page.locator('#transformGridBody tr')).toHaveCount(50);
  await page.locator('#btnTransformNextPage').click();
  await expect(page.locator('#transformPageIndicator')).toHaveText('Page 2 / 3');
  await page.locator('#btnStepTrim').click();
  await expect(page.locator('#appliedStepsList')).toContainText('Trim Whitespace');
  await expect(page.locator('.steps-pane')).toBeVisible();
  await page.locator('#transformPageSizeSelect').selectOption('25');
  await expect(page.locator('#transformGridBody tr')).toHaveCount(25);
  await expect(page.locator('#transformPageIndicator')).toHaveText('Page 1 / 6');
});

test('dialogs support Escape, focus trapping, and focus return', async ({ page }) => {
  await page.locator('#btnPasteModal').click();
  await expect(page.locator('#pasteNameInput')).toBeFocused();
  await page.locator('#btnPasteImport').focus();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Close paste dialog' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#pasteModal')).toBeHidden();
  await expect(page.locator('#btnPasteModal')).toBeFocused();
});

test('Excel imports use local chunks even when all external network requests are blocked', async ({ page }) => {
  await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort());
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Region', 'Revenue'], ['North', 100], ['South', 200]]), 'Sales');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Month', 'Cost'], ['January', 10]]), 'Costs');
  await page.locator('#fileInput').setInputFiles({ name: 'workbook.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }) });
  await expect(page.locator('#sheetModal')).toBeVisible();
  await page.locator('#sheetCheckboxes input').nth(1).check();
  await page.locator('#btnSheetImport').click();
  await expect(page.locator('.dataset-item')).toHaveCount(2);
  await expect(page.locator('#sheetModal')).toBeHidden();
});

test('saved projects reopen correctly and allow additional visuals and pages', async ({ page }, testInfo) => {
  await page.locator('#btnEmptySample').click();
  await page.locator('[data-view="report"]').click();
  await expect(page.locator('.widget-card').first()).toBeVisible();
  if (testInfo.project.name === 'mobile') {
    await page.locator('#btnTogglePane').click();
    await expect(page.locator('#visualBuilderPane')).toBeVisible();
    await page.locator('#vbTitle').fill('Shared overview');
    await page.locator('#btnClosePane').click();
  }
  const downloadPromise = page.waitForEvent('download');
  await page.locator('#btnSaveProject').click();
  const download = await downloadPromise;
  const bytes = await readFile(await download.path());
  const project = JSON.parse(bytes);
  expect(project.version).toBe(2);
  await page.reload();
  await page.locator('#projectFileInput').setInputFiles({ name: 'example.pulsebi.json', mimeType: 'application/json', buffer: bytes });
  await expect(page.locator('.widget-card')).toHaveCount(project.report.pages[0].widgets.length);
  if (process.env.UPDATE_README_SCREENSHOT && testInfo.project.name === 'desktop') await page.screenshot({ path: 'docs/overview.png' });
  await page.locator('[data-add-visual="kpi"]').click();
  const ids = await page.locator('.widget-card').evaluateAll(cards => cards.map(card => card.dataset.widgetId));
  expect(new Set(ids).size).toBe(ids.length);
  await page.locator('#btnAddPage').click();
  await expect(page.locator('.page-tab')).toHaveCount(2);
  await expect(page.locator('#reportTitle')).toHaveText('Page 2');
});

test('the first chart click applies its cross-filter to KPI cards', async ({ page }) => {
  await loadRows(page);
  await page.locator('[data-view="report"]').click();
  await expect(page.locator('.widget-kpi-val').first()).toHaveText('130');
  await page.locator('.cross-filter-target[data-cf-col="Region"]').first().click();
  await expect(page.locator('#activeFiltersBar')).toBeVisible();
  await expect(page.locator('.widget-kpi-val').first()).toHaveText('65');
  await page.locator('#btnClearAllCf').click();
  await expect(page.locator('.widget-kpi-val').first()).toHaveText('130');
});
