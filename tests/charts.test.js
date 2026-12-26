import test from 'node:test';
import assert from 'node:assert/strict';
import { renderWidgetContent } from '../js/charts.js';
import { profileDataset } from '../js/parser.js';

test('clicking a monthly date group filters by the month, not an exact raw date', () => {
  const dataset = { columns: ['Date', 'Revenue'], rows: [
    { Date: '2026-01-02', Revenue: 10 }, { Date: '2026-01-31', Revenue: 20 }, { Date: '2026-02-01', Revenue: 50 },
  ] };
  dataset.profile = profileDataset(dataset.columns, dataset.rows);
  const html = renderWidgetContent({ id: 'w_2', type: 'kpi', datasetId: 'ds_1', value: 'Revenue', aggregation: 'sum' }, dataset, {
    crossFilters: { w_1: { datasetId: 'ds_1', col: 'Date', values: ['2026-01'] } },
  });
  assert.match(html, /widget-kpi-val">30</);
  assert.match(html, /2 rows/);
});

test('missing dataset visuals show an empty message', () => {
  assert.match(renderWidgetContent({ type: 'bar' }, undefined), /No dataset rows available/);
});
