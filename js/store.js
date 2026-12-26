// Lightweight reactive store for datasets, reversible transform pipeline, and multi-page reports.

import { isDateType, isNumericType, matrixToTable, profileDataset } from './parser.js';
import { executeTransformSteps } from './transforms.js';
import { datasetOrder, validateProject } from './project.js';

let nextId = 1;
let nextPageId = 1;
let nextWidgetId = 1;

function makePage(name = `Page ${nextPageId}`) {
  return { id: `pg_${nextPageId++}`, name, widgets: [] };
}

const initialPage = makePage('Page 1');

export const state = {
  view: 'data', // 'data' | 'transform' | 'report'
  datasets: [],
  activeDatasetId: null,
  selectedColumn: null,
  searchQuery: '',
  sortCol: null,
  sortDir: 'asc',
  page: 1,
  pageSize: 50,
  transformPage: 1,
  transformPageSize: 50,
  report: {
    pages: [initialPage],
    activePageId: initialPage.id,
    selectedWidgetId: null,
    palette: 'gold',
    crossFilters: {}, // { [widgetId]: { datasetId, col, values: string[] } }
  },
};

const listeners = new Set();

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function notify() {
  for (const fn of listeners) fn(state);
}

export function getActiveDataset() {
  return state.datasets.find(d => d.id === state.activeDatasetId) || null;
}

export function getActiveReportPage() {
  return state.report.pages.find(p => p.id === state.report.activePageId) || state.report.pages[0] || null;
}

export function getSelectedWidget() {
  const pg = getActiveReportPage();
  if (!pg || !state.report.selectedWidgetId) return null;
  return pg.widgets.find(w => w.id === state.report.selectedWidgetId) || null;
}

export function applyPipeline(dataset, datasets = state.datasets) {
  const result = executeTransformSteps(
    dataset.baseColumns,
    dataset.baseRows,
    dataset.steps,
    datasets,
    dataset.id
  );
  dataset.columns = result.columns;
  dataset.rows = result.rows;
  dataset.stepMeta = result.stepMeta;
  dataset.profile = profileDataset(dataset.columns, dataset.rows, dataset.typeOverrides);
  if (datasets === state.datasets && state.activeDatasetId === dataset.id && state.selectedColumn && !dataset.columns.includes(state.selectedColumn)) {
    state.selectedColumn = dataset.columns[0] || null;
  }
}

function refreshDependentJoins(changedDatasetId) {
  const changed = new Set([changedDatasetId]);
  for (const ds of datasetOrder(state.datasets)) {
    if (ds.id !== changedDatasetId && ds.steps.some(s => s.type === 'join' && s.enabled !== false && changed.has(s.rightDatasetId))) {
      applyPipeline(ds);
      changed.add(ds.id);
    }
  }
}

export function addDataset(parsed) {
  const id = `ds_${nextId++}`;
  const dataset = {
    id,
    name: parsed.name || `Table ${nextId}`,
    format: parsed.format || 'CSV',
    detail: parsed.detail || '',
    matrix: parsed.matrix || null,
    headerRowIdx: parsed.headerRowIdx ?? 0,
    baseColumns: [...parsed.columns],
    baseRows: parsed.rows.map(r => ({ ...r })),
    typeOverrides: {},
    steps: [],
    stepMeta: {},
    columns: [],
    rows: [],
    profile: null,
  };
  applyPipeline(dataset);
  state.datasets.push(dataset);
  state.activeDatasetId = id;
  state.selectedColumn = dataset.columns[0] || null;
  state.sortCol = null;
  state.searchQuery = '';
  state.page = 1;
  notify();
  return dataset;
}

export function duplicateActiveAsNewTable(newName) {
  const ds = getActiveDataset();
  if (!ds) return null;
  const name = (newName || '').trim() || `${ds.name} (Query)`;
  const matrix = [ds.columns, ...ds.rows.map(r => ds.columns.map(c => r[c] ?? ''))];
  return addDataset({
    name,
    format: 'Derived',
    detail: `From ${ds.name} (${ds.steps.filter(s => s.enabled !== false).length} steps)`,
    columns: [...ds.columns],
    rows: ds.rows.map(r => ({ ...r })),
    matrix,
    headerRowIdx: 0,
  });
}

export function selectDataset(id) {
  const ds = state.datasets.find(d => d.id === id);
  if (!ds) return;
  state.activeDatasetId = id;
  state.selectedColumn = ds.columns[0] || null;
  state.sortCol = null;
  state.searchQuery = '';
  state.page = 1;
  notify();
}

export function removeDataset(id) {
  state.datasets = state.datasets.filter(d => d.id !== id);
  if (state.activeDatasetId === id) {
    const next = state.datasets[0] || null;
    state.activeDatasetId = next ? next.id : null;
    state.selectedColumn = next ? next.columns[0] || null : null;
  }
  refreshDependentJoins(id);
  state.page = 1;
  state.transformPage = 1;
  for (const [widgetId, filter] of Object.entries(state.report.crossFilters)) {
    if (filter.datasetId === id) delete state.report.crossFilters[widgetId];
  }
  notify();
}

export function setHeaderRow(rowIdx) {
  const ds = getActiveDataset();
  if (!ds || !ds.matrix) return;
  const table = matrixToTable(ds.matrix, rowIdx);
  ds.headerRowIdx = table.headerRowIdx;
  ds.baseColumns = table.columns;
  ds.baseRows = table.rows;
  ds.typeOverrides = {};
  ds.steps = [];
  applyPipeline(ds);
  refreshDependentJoins(ds.id);
  state.selectedColumn = ds.columns[0] || null;
  state.sortCol = null;
  state.page = 1;
  notify();
}

export function setColumnTypeOverride(col, newType) {
  const ds = getActiveDataset();
  if (!ds) return;
  if (newType === 'auto') delete ds.typeOverrides[col];
  else ds.typeOverrides[col] = newType;
  ds.profile = profileDataset(ds.columns, ds.rows, ds.typeOverrides);
  notify();
}

export function renameColumn(oldName, newName) {
  const ds = getActiveDataset();
  const clean = String(newName || '').trim();
  if (!ds || !clean || clean === oldName) return false;
  if (ds.columns.includes(clean)) return false;

  if (ds.typeOverrides[oldName]) {
    ds.typeOverrides[clean] = ds.typeOverrides[oldName];
    delete ds.typeOverrides[oldName];
  }
  ds.steps.push({
    id: `st_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
    type: 'rename',
    enabled: true,
    label: `Rename "${oldName}" → "${clean}"`,
    from: oldName,
    to: clean,
  });
  applyPipeline(ds);
  refreshDependentJoins(ds.id);
  if (state.selectedColumn === oldName) state.selectedColumn = clean;
  if (state.sortCol === oldName) state.sortCol = clean;
  notify();
  return true;
}

export function addStep(stepOrType, label) {
  const ds = getActiveDataset();
  if (!ds) return;
  const step = typeof stepOrType === 'string'
    ? { type: stepOrType, label }
    : { ...stepOrType };
  step.id = `st_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`;
  if (step.enabled === undefined) step.enabled = true;
  datasetOrder(state.datasets.map(dataset => dataset.id === ds.id ? { ...dataset, steps: [...dataset.steps, step] } : dataset));
  ds.steps.push(step);
  applyPipeline(ds);
  refreshDependentJoins(ds.id);
  state.page = 1;
  notify();
}

export function toggleStep(stepId) {
  const ds = getActiveDataset();
  if (!ds) return;
  const step = ds.steps.find(s => s.id === stepId);
  if (!step) return;
  const enabled = step.enabled === false;
  datasetOrder(state.datasets.map(dataset => dataset.id === ds.id
    ? { ...dataset, steps: dataset.steps.map(item => item.id === stepId ? { ...item, enabled } : item) }
    : dataset));
  step.enabled = enabled;
  applyPipeline(ds);
  refreshDependentJoins(ds.id);
  state.page = 1;
  notify();
}

export function moveStep(stepId, delta) {
  const ds = getActiveDataset();
  if (!ds) return;
  const idx = ds.steps.findIndex(s => s.id === stepId);
  const nextIdx = idx + delta;
  if (idx === -1 || nextIdx < 0 || nextIdx >= ds.steps.length) return;
  const [item] = ds.steps.splice(idx, 1);
  ds.steps.splice(nextIdx, 0, item);
  applyPipeline(ds);
  refreshDependentJoins(ds.id);
  notify();
}

export function removeStep(stepId) {
  const ds = getActiveDataset();
  if (!ds) return;
  ds.steps = ds.steps.filter(s => s.id !== stepId);
  applyPipeline(ds);
  refreshDependentJoins(ds.id);
  notify();
}

export function clearSteps() {
  const ds = getActiveDataset();
  if (!ds) return;
  ds.steps = [];
  applyPipeline(ds);
  refreshDependentJoins(ds.id);
  state.page = 1;
  notify();
}

export function redetectAllTypes() {
  const ds = getActiveDataset();
  if (!ds) return;
  ds.typeOverrides = {};
  ds.profile = profileDataset(ds.columns, ds.rows, {});
  notify();
}

// ---------- Report Pages & Widgets (Milestone 3) ----------

function pickDefaultFields(ds, type) {
  const cols = ds?.columns || [];
  const prof = ds?.profile?.columns || {};
  const nums = cols.filter(c => isNumericType(prof[c]?.type) && !/id$/i.test(c));
  const dates = cols.filter(c => isDateType(prof[c]?.type));
  const cats = cols.filter(c => prof[c]?.type === 'category' || (prof[c]?.type === 'text' && prof[c]?.uniqueCount <= 20));
  const primaryNum = nums.find(c => /revenue|sales|amount|profit|total|salary|sessions|value/i.test(c)) || nums[0] || '__count__';

  let axis = cats[0] || dates[0] || cols[0] || '';
  if ((type === 'line' || type === 'area') && dates[0]) axis = dates[0];
  if (type === 'scatter') axis = nums[0] || cols[0] || '';

  const value = type === 'scatter' ? (nums[1] || nums[0] || '__count__') : primaryNum;
  const legend = (type === 'matrix' && cats[1]) ? cats[1] : '';
  const aggregation = (value !== '__count__' && prof[value]?.type === 'percentage') ? 'avg' : 'sum';

  const typeLabel = {
    bar: 'Bar', column: 'Column', line: 'Line', area: 'Area',
    donut: 'Donut', pie: 'Pie', scatter: 'Scatter', kpi: 'KPI', matrix: 'Matrix', table: 'Table',
  }[type] || 'Visual';

  const title = type === 'kpi'
    ? (value === '__count__' ? 'Total Rows' : `${aggregation === 'avg' ? 'Avg' : 'Total'} ${value}`)
    : type === 'table'
      ? `${ds?.name || 'Data'} Table`
      : value === '__count__'
        ? `Count by ${axis}`
        : `${value} by ${axis}`;

  return { axis, legend, value, aggregation, title: title || typeLabel };
}

function nextSlotOnPage(pg, w, h) {
  if (!pg.widgets.length) return { col: 1, row: 1 };
  let maxRowEnd = 1;
  let lastRowStart = 1;
  let lastRowColEnd = 1;
  for (const wid of pg.widgets) {
    const rEnd = (wid.row || 1) + (wid.h || 2);
    if (rEnd > maxRowEnd) maxRowEnd = rEnd;
    if ((wid.row || 1) >= lastRowStart) {
      if ((wid.row || 1) > lastRowStart) {
        lastRowStart = wid.row || 1;
        lastRowColEnd = (wid.col || 1) + (wid.w || 6);
      } else {
        lastRowColEnd = Math.max(lastRowColEnd, (wid.col || 1) + (wid.w || 6));
      }
    }
  }
  if (lastRowColEnd + w - 1 <= 12) {
    return { col: lastRowColEnd, row: lastRowStart };
  }
  return { col: 1, row: maxRowEnd };
}

export function addWidget(type = 'bar', overrides = {}, silent = false) {
  const ds = getActiveDataset();
  const pg = getActiveReportPage();
  if (!pg) return null;

  const defaults = pickDefaultFields(ds, type);
  const w = overrides.w ?? (type === 'kpi' ? 3 : type === 'table' || type === 'matrix' ? 6 : 6);
  const h = overrides.h ?? (type === 'kpi' ? 1 : 2);
  const pos = (overrides.col && overrides.row) ? { col: overrides.col, row: overrides.row } : nextSlotOnPage(pg, w, h);

  const widget = {
    id: `w_${nextWidgetId++}`,
    type,
    datasetId: overrides.datasetId || ds?.id || '',
    title: overrides.title ?? defaults.title,
    axis: overrides.axis ?? defaults.axis,
    legend: overrides.legend ?? defaults.legend,
    value: overrides.value ?? defaults.value,
    aggregation: overrides.aggregation ?? defaults.aggregation,
    topN: overrides.topN ?? (type === 'donut' || type === 'pie' ? 6 : 10),
    sortBy: overrides.sortBy ?? (type === 'line' || type === 'area' ? 'label_asc' : 'value_desc'),
    filterCol: overrides.filterCol ?? '',
    filterOp: overrides.filterOp ?? 'equals',
    filterVal: overrides.filterVal ?? '',
    col: pos.col,
    row: pos.row,
    w,
    h,
  };

  pg.widgets.push(widget);
  state.report.selectedWidgetId = widget.id;
  if (!silent) notify();
  return widget;
}

export function updateWidget(widgetId, patch, silent = false) {
  const pg = getActiveReportPage();
  if (!pg) return;
  const w = pg.widgets.find(x => x.id === widgetId);
  if (!w) return;
  Object.assign(w, patch);
  if (!silent) notify();
}

export function deleteWidget(widgetId) {
  const pg = getActiveReportPage();
  if (!pg) return;
  pg.widgets = pg.widgets.filter(w => w.id !== widgetId);
  delete state.report.crossFilters[widgetId];
  if (state.report.selectedWidgetId === widgetId) {
    state.report.selectedWidgetId = pg.widgets[0]?.id || null;
  }
  notify();
}

export function duplicateWidget(widgetId) {
  const pg = getActiveReportPage();
  if (!pg) return null;
  const orig = pg.widgets.find(w => w.id === widgetId);
  if (!orig) return null;
  return addWidget(orig.type, {
    ...orig,
    title: `${orig.title} (Copy)`,
    col: undefined,
    row: undefined,
  });
}

export function selectWidget(widgetId) {
  state.report.selectedWidgetId = widgetId;
  notify();
}

export function setReportPalette(palette) {
  state.report.palette = palette || 'gold';
  notify();
}

export function toggleCrossFilter(sourceWidgetId, datasetId, col, value) {
  if (!col || value === undefined || value === null) return;
  const cur = state.report.crossFilters[sourceWidgetId];
  const valStr = String(value);
  if (cur && cur.col === col && cur.values.includes(valStr)) {
    const nextVals = cur.values.filter(v => v !== valStr);
    if (nextVals.length === 0) delete state.report.crossFilters[sourceWidgetId];
    else state.report.crossFilters[sourceWidgetId] = { datasetId, col, values: nextVals };
  } else {
    state.report.crossFilters[sourceWidgetId] = { datasetId, col, values: [valStr] };
  }
  notify();
}

export function setSlicerValues(widgetId, datasetId, col, values) {
  if (!values || values.length === 0) {
    delete state.report.crossFilters[widgetId];
  } else {
    state.report.crossFilters[widgetId] = { datasetId, col, values: values.map(String) };
  }
  notify();
}

export function clearAllCrossFilters() {
  state.report.crossFilters = {};
  notify();
}

export function serializeProject() {
  return {
    version: 2,
    savedAt: new Date().toISOString(),
    activeDatasetId: state.activeDatasetId,
    view: state.view,
    datasets: state.datasets.map(d => ({
      id: d.id,
      name: d.name,
      format: d.format,
      detail: d.detail,
      headerRowIdx: d.headerRowIdx,
      matrix: d.matrix,
      baseColumns: d.baseColumns,
      baseRows: d.baseRows,
      typeOverrides: d.typeOverrides,
      steps: d.steps,
    })),
    report: {
      pages: state.report.pages,
      activePageId: state.report.activePageId,
      palette: state.report.palette,
      selectedWidgetId: state.report.selectedWidgetId,
      crossFilters: state.report.crossFilters,
    },
  };
}

export function loadProjectData(proj) {
  const project = validateProject(proj);
  const datasets = project.datasets.map(raw => {
    const ds = {
      id: raw.id,
      name: raw.name || 'Dataset',
      format: raw.format || 'CSV',
      detail: raw.detail || '',
      matrix: raw.matrix || null,
      headerRowIdx: raw.headerRowIdx ?? 0,
      baseColumns: [...(raw.baseColumns || [])],
      baseRows: (raw.baseRows || []).map(r => ({ ...r })),
      typeOverrides: { ...(raw.typeOverrides || {}) },
      steps: (raw.steps || []).map(s => ({ ...s })),
      stepMeta: {},
      columns: [],
      rows: [],
      profile: null,
    };
    return ds;
  });
  for (const dataset of datasetOrder(datasets)) applyPipeline(dataset, datasets);
  const maxId = (items, prefix) => Math.max(0, ...items.map(item => {
    const match = item.id.match(new RegExp(`^${prefix}_(\\d+)$`));
    return match ? Number(match[1]) : 0;
  }));
  const pages = project.report?.pages?.length ? project.report.pages : [{ id: 'pg_1', name: 'Page 1', widgets: [] }];
  const widgets = pages.flatMap(page => page.widgets);
  nextId = maxId(datasets, 'ds') + 1;
  nextPageId = maxId(pages, 'pg') + 1;
  nextWidgetId = maxId(widgets, 'w') + 1;
  state.datasets = datasets;

  state.activeDatasetId = state.datasets.some(d => d.id === project.activeDatasetId)
    ? project.activeDatasetId
    : (state.datasets[0]?.id || null);
  const active = getActiveDataset();
  state.selectedColumn = active?.columns[0] || null;
  state.sortCol = null;
  state.searchQuery = '';
  state.page = 1;
  state.transformPage = 1;
  const activePage = pages.find(page => page.id === project.report?.activePageId) || pages[0];
  state.report = {
    pages,
    activePageId: activePage.id,
    selectedWidgetId: activePage.widgets.find(widget => widget.id === project.report?.selectedWidgetId)?.id || activePage.widgets[0]?.id || null,
    palette: ['gold', 'ocean', 'emerald', 'sunset', 'mono'].includes(project.report?.palette) ? project.report.palette : 'gold',
    crossFilters: Object.fromEntries(Object.entries(project.report?.crossFilters || {}).filter(([widgetId, filter]) =>
      widgets.some(widget => widget.id === widgetId) && filter && Array.isArray(filter.values) &&
      datasets.some(dataset => dataset.id === filter.datasetId && dataset.columns.includes(filter.col))
    )),
  };
  state.view = state.datasets.length && ['data', 'transform', 'report'].includes(project.view) ? project.view : state.datasets.length ? 'report' : 'data';
  notify();
}

export function autoDraftReport() {
  const ds = getActiveDataset();
  const pg = getActiveReportPage();
  if (!ds || !pg) return;
  for (const widget of pg.widgets) delete state.report.crossFilters[widget.id];
  pg.widgets = [];
  const prof = ds.profile.columns;
  const nums = ds.columns.filter(c => isNumericType(prof[c]?.type) && !/id$/i.test(c));

  // Row 1: up to 4 KPI cards
  addWidget('kpi', { title: 'Total Rows', value: '__count__', aggregation: 'count', col: 1, row: 1, w: 3, h: 1 }, true);
  nums.slice(0, 3).forEach((col, i) => {
    const agg = prof[col].type === 'percentage' ? 'avg' : 'sum';
    addWidget('kpi', {
      title: `${agg === 'avg' ? 'Avg' : 'Total'} ${col}`,
      value: col,
      aggregation: agg,
      col: 4 + i * 3,
      row: 1,
      w: 3,
      h: 1,
    }, true);
  });

  // Row 2+: Recommended charts
  const recs = ds.profile.recommendations;
  recs.forEach((rec, i) => {
    const row = 2 + Math.floor(i / 2) * 2;
    const col = (i % 2) * 6 + 1;
    addWidget(rec.kind, {
      title: rec.title,
      axis: rec.dimension,
      value: rec.measure,
      col,
      row,
      w: 6,
      h: 2,
    }, true);
  });

  if (!recs.length) {
    addWidget('table', { title: `${ds.name} Preview`, col: 1, row: 2, w: 12, h: 2 }, true);
  }
  state.report.selectedWidgetId = pg.widgets[0]?.id || null;
  notify();
}

export function clearReportPage() {
  const pg = getActiveReportPage();
  if (!pg) return;
  for (const widget of pg.widgets) delete state.report.crossFilters[widget.id];
  pg.widgets = [];
  state.report.selectedWidgetId = null;
  notify();
}

export function addReportPage(name) {
  const pg = makePage(name || `Page ${state.report.pages.length + 1}`);
  state.report.pages.push(pg);
  state.report.activePageId = pg.id;
  state.report.selectedWidgetId = null;
  notify();
  return pg;
}

export function selectReportPage(pageId) {
  const pg = state.report.pages.find(p => p.id === pageId);
  if (!pg) return;
  state.report.activePageId = pageId;
  state.report.selectedWidgetId = pg.widgets[0]?.id || null;
  notify();
}

export function renameReportPage(pageId, newName) {
  const pg = state.report.pages.find(p => p.id === pageId);
  const clean = String(newName || '').trim();
  if (!pg || !clean) return;
  pg.name = clean;
  notify();
}

export function deleteReportPage(pageId) {
  if (state.report.pages.length <= 1) return;
  const removed = state.report.pages.find(page => page.id === pageId);
  for (const widget of removed?.widgets || []) delete state.report.crossFilters[widget.id];
  state.report.pages = state.report.pages.filter(p => p.id !== pageId);
  if (state.report.activePageId === pageId) {
    state.report.activePageId = state.report.pages[0].id;
    state.report.selectedWidgetId = state.report.pages[0].widgets[0]?.id || null;
  }
  notify();
}

export function setView(view) {
  state.view = view;
  if (view === 'report') {
    const pg = getActiveReportPage();
    if (pg && pg.widgets.length === 0 && getActiveDataset()) {
      autoDraftReport();
      return;
    }
  }
  notify();
}
