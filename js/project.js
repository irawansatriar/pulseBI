const validId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]+$/.test(value);
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const scalar = value => value === null || ['string', 'number', 'boolean'].includes(typeof value);

function requireValue(condition, message) {
  if (!condition) throw new Error(`Invalid PulseBI project: ${message}`);
}

export function datasetOrder(datasets) {
  const byId = new Map(datasets.map(dataset => [dataset.id, dataset]));
  const visited = new Set();
  const visiting = new Set();
  const ordered = [];
  function visit(dataset) {
    if (visited.has(dataset.id)) return;
    requireValue(!visiting.has(dataset.id), 'join dependencies contain a cycle.');
    visiting.add(dataset.id);
    for (const step of dataset.steps) {
      if (step.type === 'join' && step.enabled !== false && byId.has(step.rightDatasetId)) {
        visit(byId.get(step.rightDatasetId));
      }
    }
    visiting.delete(dataset.id);
    visited.add(dataset.id);
    ordered.push(dataset);
  }
  datasets.forEach(visit);
  return ordered;
}

// Validate the entire file before replacing the current workspace.
export function validateProject(project) {
  requireValue(record(project) && Array.isArray(project.datasets), 'expected a datasets array.');
  requireValue([1, 2].includes(project.version), 'unsupported version (supported: 1 and 2).');
  const ids = new Set();
  for (const dataset of project.datasets) {
    requireValue(record(dataset) && validId(dataset.id) && !ids.has(dataset.id), 'dataset IDs must be valid and unique.');
    ids.add(dataset.id);
    for (const key of ['name', 'format', 'detail']) requireValue(dataset[key] === undefined || typeof dataset[key] === 'string', `dataset ${key} must be text.`);
    requireValue(dataset.headerRowIdx === undefined || (Number.isInteger(dataset.headerRowIdx) && dataset.headerRowIdx >= 0), 'invalid source header row.');
    requireValue(Array.isArray(dataset.baseColumns) && dataset.baseColumns.every(column => typeof column === 'string'), 'invalid dataset columns.');
    requireValue(new Set(dataset.baseColumns).size === dataset.baseColumns.length, 'duplicate dataset columns.');
    requireValue(Array.isArray(dataset.baseRows) && dataset.baseRows.every(row => record(row) && Object.values(row).every(scalar)), 'dataset rows must contain scalar values.');
    requireValue(Array.isArray(dataset.steps) && dataset.steps.every(step => record(step) && validId(step.id) && typeof step.type === 'string'), 'invalid transform steps.');
    requireValue(new Set(dataset.steps.map(step => step.id)).size === dataset.steps.length, 'duplicate transform IDs.');
    requireValue(dataset.typeOverrides === undefined || record(dataset.typeOverrides), 'invalid type overrides.');
    const types = ['text', 'category', 'integer', 'float', 'currency', 'percentage', 'date', 'datetime', 'boolean', 'id', 'email', 'url'];
    requireValue(Object.values(dataset.typeOverrides || {}).every(type => types.includes(type)), 'unknown column type override.');
    requireValue(dataset.matrix == null || (Array.isArray(dataset.matrix) && dataset.matrix.every(row => Array.isArray(row) && row.every(scalar))), 'invalid source matrix.');
  }
  if (project.report !== undefined) {
    requireValue(record(project.report) && Array.isArray(project.report.pages), 'invalid report pages.');
    const pageIds = new Set();
    const widgetIds = new Set();
    const visualTypes = ['bar', 'column', 'line', 'area', 'donut', 'pie', 'scatter', 'kpi', 'matrix', 'table', 'slicer'];
    for (const page of project.report.pages) {
      requireValue(record(page) && validId(page.id) && !pageIds.has(page.id) && Array.isArray(page.widgets), 'invalid or duplicate report page.');
      requireValue(typeof page.name === 'string', 'report pages need names.');
      pageIds.add(page.id);
      for (const widget of page.widgets) {
        requireValue(record(widget) && validId(widget.id) && !widgetIds.has(widget.id), 'invalid or duplicate visual ID.');
        requireValue(visualTypes.includes(widget.type), 'unknown visual type.');
        for (const key of ['title', 'datasetId', 'axis', 'legend', 'value', 'aggregation', 'sortBy', 'filterCol', 'filterOp']) {
          requireValue(widget[key] === undefined || typeof widget[key] === 'string', `visual ${key} must be text.`);
        }
        requireValue(widget.filterVal === undefined || scalar(widget.filterVal), 'invalid visual filter value.');
        requireValue(widget.topN === undefined || (Number.isInteger(widget.topN) && widget.topN >= 0), 'invalid visual row limit.');
        for (const key of ['col', 'row', 'w', 'h']) {
          requireValue(widget[key] === undefined || (Number.isInteger(widget[key]) && widget[key] >= 1 && widget[key] <= (key === 'row' ? 10000 : key === 'h' ? 100 : 12)), 'invalid visual layout.');
        }
        widgetIds.add(widget.id);
      }
    }
  }
  requireValue(project.report?.crossFilters === undefined || record(project.report.crossFilters), 'invalid cross-filters.');
  for (const filter of Object.values(project.report?.crossFilters || {})) {
    requireValue(record(filter) && typeof filter.datasetId === 'string' && typeof filter.col === 'string' && Array.isArray(filter.values) && filter.values.every(scalar), 'invalid cross-filter values.');
  }
  datasetOrder(project.datasets);
  return structuredClone(project);
}
