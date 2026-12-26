import test from 'node:test';
import assert from 'node:assert/strict';
import {
  state, loadProjectData, serializeProject, addDataset, addStep, addReportPage, addWidget,
  selectDataset, removeDataset, toggleCrossFilter, deleteWidget, deleteReportPage,
} from '../js/store.js';

const table = (id, name, rows, steps = []) => ({ id, name, format: 'JSON', baseColumns: Object.keys(rows[0]), baseRows: rows, typeOverrides: {}, steps });
const join = (id, rightDatasetId) => ({ id, type: 'join', rightDatasetId, leftKey: 'Key', rightKey: 'Key', joinType: 'left', enabled: true });
const fixture = () => ({ version: 1, datasets: [
  table('ds_100', 'Left', [{ Key: 'a', Amount: 10 }], [join('st_1', 'ds_200')]),
  table('ds_200', 'Right', [{ Key: 'a', Region: 'North' }]),
], report: { pages: [{ id: 'pg_100', name: 'Overview', widgets: [{ id: 'w_200', type: 'kpi', datasetId: 'ds_100', value: '__count__', col: 1, row: 1, w: 3, h: 1 }] }], activePageId: 'pg_100', palette: 'emerald' } });

test('restores joins independently of dataset order, preserving original display order', () => {
  loadProjectData(fixture());
  assert.equal(state.datasets[0].id, 'ds_100');
  assert.equal(state.datasets[0].rows[0].Region, 'North');
  assert.equal(state.datasets[0].stepMeta.st_1.error, undefined);
});

test('restored counters cannot collide with loaded pages, widgets, or datasets', () => {
  loadProjectData(fixture());
  const widget = addWidget('bar');
  assert.equal(widget.id, 'w_201');
  assert.equal(addReportPage().id, 'pg_101');
  const dataset = addDataset({ name: 'New', columns: ['Name'], rows: [{ Name: 'new' }] });
  assert.equal(dataset.id, 'ds_201');
});

test('invalid or cyclic files leave the current workspace intact', () => {
  loadProjectData(fixture());
  const before = JSON.stringify(serializeProject().datasets);
  const bad = fixture(); bad.datasets[1].baseRows = 'bad';
  assert.throws(() => loadProjectData(bad), /rows/);
  const cyclic = fixture(); cyclic.datasets[1].steps = [join('st_2', 'ds_100')];
  assert.throws(() => loadProjectData(cyclic), /cycle/);
  assert.equal(JSON.stringify(serializeProject().datasets), before);
  assert.throws(() => loadProjectData({ version: 50, datasets: [] }), /version/);
});

test('version 2 round trips source headers, selected page, palette, view, and active filters', () => {
  loadProjectData(fixture());
  state.datasets[0].matrix = [['Key', 'Amount'], ['a', 10]];
  state.view = 'transform';
  toggleCrossFilter('w_200', 'ds_100', 'Region', 'North');
  const saved = JSON.parse(JSON.stringify(serializeProject()));
  loadProjectData(saved);
  assert.equal(state.view, 'transform');
  assert.equal(state.report.palette, 'emerald');
  assert.deepEqual(state.datasets[0].matrix, [['Key', 'Amount'], ['a', 10]]);
  assert.deepEqual(state.report.crossFilters.w_200.values, ['North']);
});

test('join changes refresh all dependent tables and cycles are rejected before mutation', () => {
  const project = fixture();
  project.datasets.unshift(table('ds_50', 'Outer', [{ Key: 'a' }], [join('st_3', 'ds_100')]));
  loadProjectData(project);
  selectDataset('ds_200');
  addStep({ type: 'replace', label: 'Update Region', column: 'Region', find: 'North', replaceWith: 'South', mode: 'exact' });
  assert.equal(state.datasets[0].rows[0].Region, 'South');
  assert.throws(() => addStep(join('st_cycle', 'ds_50')), /cycle/);
  assert.equal(state.datasets.find(dataset => dataset.id === 'ds_200').steps.length, 1);
});

test('deleting visuals, pages, or datasets clears their cross-filters', () => {
  loadProjectData(fixture());
  toggleCrossFilter('w_200', 'ds_100', 'Region', 'North');
  deleteWidget('w_200');
  assert.deepEqual(state.report.crossFilters, {});
  const widget = addWidget('bar');
  toggleCrossFilter(widget.id, 'ds_100', 'Region', 'North');
  addReportPage();
  deleteReportPage('pg_100');
  assert.deepEqual(state.report.crossFilters, {});
  state.report.crossFilters.example = { datasetId: 'ds_100', col: 'Region', values: ['North'] };
  removeDataset('ds_100');
  assert.deepEqual(state.report.crossFilters, {});
});
