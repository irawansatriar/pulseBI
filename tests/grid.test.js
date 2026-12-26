import test from 'node:test';
import assert from 'node:assert/strict';
import { createGridModel } from '../js/grid.js';
import { profileDataset } from '../js/parser.js';

const columns = ['Label', 'Amount', 'Date'];
const rows = Array.from({ length: 130 }, (_, index) => ({ Label: `Row ${index + 1}`, Amount: 130 - index, Date: index % 2 ? '12/31/2025' : '01/01/2026' }));
const dataset = { id: 'ds_1', columns, rows, profile: profileDataset(columns, rows) };

test('search and numeric sorting include rows beyond the first page', () => {
  const found = createGridModel(dataset, { query: 'Row 130', pageSize: 25 });
  assert.equal(found.count, 1);
  assert.equal(found.rows[0].original.Amount, 1);
  const sorted = createGridModel(dataset, { sortCol: 'Amount', sortDir: 'asc', pageSize: 25 });
  assert.equal(sorted.rows.length, 25);
  assert.equal(sorted.rows[0].original.Amount, 1);
  assert.equal(sorted.rows[0].id, found.rows[0].id);
});

test('pagination clamps after filtering and respects selected row count', () => {
  const filtered = createGridModel(dataset, { query: 'Row 130', page: 6, pageSize: 25 });
  assert.equal(filtered.page, 1);
  assert.equal(filtered.rows.length, 1);
  const last = createGridModel(dataset, { page: 99, pageSize: 50 });
  assert.equal(last.page, 3);
  assert.equal(last.rows.length, 30);
});

test('dates sort chronologically and null numeric values remain last', () => {
  const sorted = createGridModel(dataset, { sortCol: 'Date', sortDir: 'asc' });
  assert.equal(sorted.rows[0].original.Date, '12/31/2025');
  const empty = { id: 'ds_2', columns: ['Amount'], rows: [{ Amount: '' }, { Amount: '10' }, { Amount: '2' }] };
  empty.profile = profileDataset(empty.columns, empty.rows, { Amount: 'integer' });
  for (const sortDir of ['asc', 'desc']) {
    const model = createGridModel(empty, { sortCol: 'Amount', sortDir });
    assert.equal(model.rows.at(-1).original.Amount, '');
    assert.equal(model.rows[0].original.Amount, sortDir === 'asc' ? '2' : '10');
  }
});
