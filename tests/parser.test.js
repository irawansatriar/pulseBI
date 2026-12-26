import test from 'node:test';
import assert from 'node:assert/strict';
import { matrixToTable, parseTextInput, parseExcelFile } from '../js/parser.js';
import * as XLSX from 'xlsx';

test('quoted CSV preserves commas, embedded newlines, escaped quotes, and BOM', () => {
  const parsed = parseTextInput('\uFEFFName,Value\r\n"North, HQ",12\r\n"Two\nlines",25\r\n"Say ""hello""",30', 'Example', 'csv');
  assert.equal(parsed.rows.length, 3);
  assert.equal(parsed.rows[0].Name, 'North, HQ');
  assert.equal(parsed.rows[1].Name, 'Two\nlines');
  assert.equal(parsed.rows[2].Name, 'Say "hello"');
});

test('duplicate and generated headers do not overwrite distinct columns', () => {
  const table = matrixToTable([['Name', 'Name', 'Name (2)', '', 'Column 4', '__proto__'], ['a', 'b', 'c', 'd', 'e', 'f']], 0);
  assert.equal(new Set(table.columns.map(column => column.toLowerCase())).size, 6);
  assert.deepEqual(table.columns.map(column => table.rows[0][column]), ['a', 'b', 'c', 'd', 'e', 'f']);
});

test('nested JSON and NDJSON extract records', () => {
  const json = parseTextInput('{"data":[{"region":{"name":"North"},"sales":12}]}');
  assert.equal(json.rows[0]['region.name'], 'North');
  assert.equal(json.rows[0].sales, 12);
  const ndjson = parseTextInput('{"name":"a","value":1}\n{"name":"b","value":2}', 'Lines', 'jsonl');
  assert.equal(ndjson.format, 'NDJSON');
  assert.equal(ndjson.rows.length, 2);
});

test('invalid JSON and empty inputs produce useful errors', () => {
  assert.throws(() => parseTextInput('{broken}', 'Broken', 'json'), /Invalid JSON/);
  assert.throws(() => parseTextInput('  '), /empty/);
});

test('Excel imports with no browser global or CDN and skips empty sheets', async () => {
  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['Region', 'Sales'], ['North', 12]]), 'Sales');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([]), 'Empty');
  const bytes = XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' });
  const sheets = await parseExcelFile({ name: 'sales.xlsx', arrayBuffer: async () => bytes });
  assert.equal(sheets.length, 1);
  assert.equal(sheets[0].matrix[1][0], 'North');
});

test('legacy Excel and ODS imports preserve non-ASCII text', async () => {
  for (const bookType of ['xls', 'ods']) {
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([['City', 'Value'], ['東京', 12]]), 'Data');
    const bytes = XLSX.write(workbook, { type: 'buffer', bookType });
    const sheets = await parseExcelFile({ name: `data.${bookType}`, arrayBuffer: async () => bytes });
    assert.equal(sheets[0].matrix[1][0], '東京');
  }
});
