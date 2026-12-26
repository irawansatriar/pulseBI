// Power BI-style Report Canvas, Page Tabs, Drag/Resize, and Field Wells controller.

import { formatTypeShort } from './parser.js';
import { renderWidgetContent } from './charts.js';
import {
  addReportPage,
  addWidget,
  autoDraftReport,
  clearAllCrossFilters,
  clearReportPage,
  deleteReportPage,
  deleteWidget,
  duplicateWidget,
  getActiveDataset,
  getActiveReportPage,
  getSelectedWidget,
  renameReportPage,
  selectReportPage,
  selectWidget,
  setReportPalette,
  setSlicerValues,
  state,
  toggleCrossFilter,
  updateWidget,
} from './store.js';

const $ = id => document.getElementById(id);

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const VISUAL_TYPES = [
  { type: 'bar', label: 'Bar' },
  { type: 'column', label: 'Column' },
  { type: 'line', label: 'Line' },
  { type: 'area', label: 'Area' },
  { type: 'donut', label: 'Donut' },
  { type: 'pie', label: 'Pie' },
  { type: 'scatter', label: 'Scatter' },
  { type: 'kpi', label: 'KPI' },
  { type: 'matrix', label: 'Matrix' },
  { type: 'table', label: 'Table' },
  { type: 'slicer', label: 'Slicer' },
];

export function initReportEvents(setStatus) {
  document.querySelectorAll('[data-add-visual]').forEach(btn => {
    btn.addEventListener('click', () => {
      const type = btn.dataset.addVisual;
      const w = addWidget(type);
      if (w) setStatus(`Added ${type.toUpperCase()} visual "${w.title}".`);
    });
  });

  $('btnAutoDraftReport').addEventListener('click', () => {
    autoDraftReport();
    setStatus('Auto-drafted report page from active dataset.');
  });

  $('btnClearReportPage').addEventListener('click', () => {
    clearReportPage();
    setStatus('Cleared visuals on current page.');
  });

  $('btnAddPage').addEventListener('click', () => {
    const pg = addReportPage();
    setStatus(`Created ${pg.name}.`);
  });

  $('reportPaletteSelect').addEventListener('change', e => {
    setReportPalette(e.target.value);
    setStatus(`Applied "${e.target.value}" color palette.`);
  });

  $('btnExportPdf').addEventListener('click', () => {
    setStatus('Opening print / PDF dialog...');
    window.print();
  });

  $('btnExportPng').addEventListener('click', () => exportReportPng(setStatus));
}

async function exportReportPng(setStatus) {
  const canvasGrid = $('reportGridCanvas');
  const pg = getActiveReportPage();
  if (!canvasGrid || !pg) return;
  const cards = Array.from(canvasGrid.querySelectorAll('.widget-card'));
  if (!cards.length) return;

  setStatus('Rendering PNG snapshot...');
  const gridRect = canvasGrid.getBoundingClientRect();
  const scale = 2;
  const pad = 24;
  const width = Math.max(800, Math.ceil(gridRect.width) + pad * 2);
  const height = Math.max(500, Math.ceil(gridRect.height) + pad * 2 + 36);

  const out = document.createElement('canvas');
  out.width = width * scale;
  out.height = height * scale;
  const ctx = out.getContext('2d');
  ctx.scale(scale, scale);

  const isDark = document.body.dataset.theme === 'dark';
  ctx.fillStyle = isDark ? '#11151d' : '#f3f4f6';
  ctx.fillRect(0, 0, width, height);

  ctx.fillStyle = isDark ? '#e2e8f0' : '#0f172a';
  ctx.font = '700 18px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
  ctx.fillText(pg.name, pad, pad + 14);

  const serializer = new XMLSerializer();

  for (const card of cards) {
    const r = card.getBoundingClientRect();
    const x = r.left - gridRect.left + pad;
    const y = r.top - gridRect.top + pad + 32;
    const w = r.width;
    const h = r.height;

    ctx.fillStyle = isDark ? '#181e29' : '#ffffff';
    ctx.strokeStyle = isDark ? '#2a3446' : '#e2e8f0';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.fill();
    ctx.stroke();

    const title = card.querySelector('.widget-title')?.textContent || '';
    ctx.fillStyle = isDark ? '#e2e8f0' : '#0f172a';
    ctx.font = '700 12px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
    ctx.fillText(title, x + 12, y + 20, w - 24);

    const kpiVal = card.querySelector('.widget-kpi-val')?.textContent;
    if (kpiVal) {
      ctx.font = '800 26px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(kpiVal, x + 12, y + 66, w - 24);
      const kpiSub = card.querySelector('.widget-kpi-sub')?.textContent || '';
      ctx.fillStyle = '#64748b';
      ctx.font = '11px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      ctx.fillText(kpiSub, x + 12, y + 86, w - 24);
      continue;
    }

    const svgEl = card.querySelector('svg');
    if (svgEl) {
      const cloned = svgEl.cloneNode(true);
      cloned.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
      cloned.style.color = isDark ? '#e2e8f0' : '#0f172a';
      const svgStr = serializer.serializeToString(cloned);
      const blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      await new Promise(resolve => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, x + 10, y + 32, w - 20, h - 42);
          URL.revokeObjectURL(url);
          resolve();
        };
        img.onerror = () => { URL.revokeObjectURL(url); resolve(); };
        img.src = url;
      });
    }
  }

  const a = document.createElement('a');
  a.download = `${pg.name.replace(/[^a-z0-9_\-]+/gi, '_')}.png`;
  a.href = out.toDataURL('image/png');
  a.click();
  setStatus(`Exported "${pg.name}.png".`);
}

export function renderReportView(setStatus) {
  const pg = getActiveReportPage();
  const canvas = $('reportGridCanvas');
  if (!pg) return;

  $('reportTitle').textContent = pg.name;
  $('reportPaletteSelect').value = state.report.palette || 'gold';
  renderActiveFiltersBar(setStatus);

  if (!pg.widgets.length) {
    canvas.innerHTML = `
      <div class="report-empty">
        <p>This report page is empty.</p>
        <p class="hint-text">Click any visual in the toolbar above (e.g. <strong>+ Bar</strong>, <strong>+ KPI</strong>, <strong>+ Slicer</strong>) or click <strong>Auto-Draft</strong>.</p>
      </div>`;
  } else {
    canvas.innerHTML = pg.widgets.map(w => {
      const ds = w.datasetId ? state.datasets.find(d => d.id === w.datasetId) : getActiveDataset();
      const isSelected = w.id === state.report.selectedWidgetId;
      const content = renderWidgetContent(w, ds, {
        palette: state.report.palette,
        crossFilters: state.report.crossFilters,
      });
      const spanStyle = `grid-column: ${w.col || 1} / span ${w.w || 6}; grid-row: ${w.row || 1} / span ${w.h || 2};`;

      return `
        <article class="widget-card ${isSelected ? 'selected' : ''}" data-widget-id="${w.id}" data-focus-key="widget-${w.id}" tabindex="0" aria-label="${esc(w.title || w.type)} visual" style="${spanStyle}">
          <div class="widget-header" data-drag-handle="${w.id}">
            <div class="widget-title-wrap">
              <span class="drag-dots" title="Drag to move">⋮⋮</span>
              <span class="widget-title" title="${esc(w.title)}">${esc(w.title)}</span>
              ${ds ? `<span class="widget-ds-tag">${esc(ds.name)}</span>` : ''}
            </div>
            <div class="widget-actions">
              <button class="icon-btn w-dup" data-wid="${w.id}" title="Duplicate visual">⧉</button>
              <button class="icon-btn w-del" data-wid="${w.id}" title="Delete visual">×</button>
            </div>
          </div>
          <div class="widget-body">${content}</div>
          <div class="widget-resize-handle" data-resize-handle="${w.id}" title="Drag to resize"></div>
        </article>`;
    }).join('');
  }

  // Slicer pill multi-select
  canvas.querySelectorAll('.slicer-pill').forEach(pill => {
    pill.addEventListener('click', e => {
      e.stopPropagation();
      const wid = pill.dataset.slicerWid;
      const col = pill.dataset.slicerCol;
      const val = pill.dataset.slicerVal;
      const w = pg.widgets.find(x => x.id === wid);
      const dsId = w?.datasetId || getActiveDataset()?.id || '';
      const cur = state.report.crossFilters[wid]?.values || [];
      const next = cur.includes(val) ? cur.filter(v => v !== val) : [...cur, val];
      setSlicerValues(wid, dsId, col, next);
    });
  });

  // Click-to-cross-filter on charts
  canvas.querySelectorAll('.cross-filter-target').forEach(el => {
    el.addEventListener('click', e => {
      e.stopPropagation();
      const card = el.closest('.widget-card');
      const wid = card?.dataset.widgetId;
      const w = pg.widgets.find(x => x.id === wid);
      const dsId = w?.datasetId || getActiveDataset()?.id || '';
      toggleCrossFilter(wid, dsId, el.dataset.cfCol, el.dataset.cfVal);
    });
  });

  // Bind widget selection, duplicate, delete, drag & resize
  canvas.querySelectorAll('.widget-card').forEach(card => {
    card.addEventListener('click', e => {
      if (e.target.closest('.widget-actions')) return;
      const wid = card.dataset.widgetId;
      if (state.report.selectedWidgetId !== wid) {
        selectWidget(wid);
      }
    });
    card.addEventListener('keydown', event => {
      if (event.target === card && (event.key === 'Enter' || event.key === ' ')) {
        event.preventDefault();
        selectWidget(card.dataset.widgetId);
      }
    });
  });

  canvas.querySelectorAll('.w-dup').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      const copy = duplicateWidget(btn.dataset.wid);
      if (copy) setStatus(`Duplicated "${copy.title}".`);
    });
  });

  canvas.querySelectorAll('.w-del').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      deleteWidget(btn.dataset.wid);
      setStatus('Removed visual.');
    });
  });

  bindDragAndResize(canvas, setStatus);
  renderPageTabs(setStatus);
  renderVisualBuilderPane(setStatus);
}

function renderActiveFiltersBar(setStatus) {
  const bar = $('activeFiltersBar');
  const entries = Object.entries(state.report.crossFilters || {});
  if (!entries.length) {
    bar.classList.add('hidden');
    bar.innerHTML = '';
    return;
  }
  bar.classList.remove('hidden');
  bar.innerHTML = `<strong style="font-size:11.5px;">Active Filters:</strong>` +
    entries.map(([wid, cf]) => `
      <span class="filter-pill">
        <span><strong>${esc(cf.col)}</strong>: ${esc(cf.values.join(', '))}</span>
        <button type="button" data-clear-cf="${wid}" title="Clear filter">×</button>
      </span>
    `).join('') +
    `<button type="button" id="btnClearAllCf" class="btn btn-secondary btn-sm" style="margin-left:auto;">Clear All Filters</button>`;

  bar.querySelectorAll('[data-clear-cf]').forEach(btn => {
    btn.addEventListener('click', () => {
      delete state.report.crossFilters[btn.dataset.clearCf];
      renderReportView(setStatus);
    });
  });
  $('btnClearAllCf')?.addEventListener('click', () => {
    clearAllCrossFilters();
    setStatus('Cleared all cross-filters.');
  });
}

function bindDragAndResize(canvas, setStatus) {
  if (window.matchMedia('(max-width: 600px)').matches) return;
  canvas.querySelectorAll('[data-drag-handle]').forEach(handle => {
    handle.addEventListener('mousedown', e => {
      if (e.target.closest('.widget-actions')) return;
      e.preventDefault();
      const wid = handle.dataset.dragHandle;
      const pg = getActiveReportPage();
      const w = pg?.widgets.find(x => x.id === wid);
      if (!w) return;

      const rect = canvas.getBoundingClientRect();
      const colWidth = (rect.width - 11 * 12) / 12;
      const rowHeight = 148;
      const startX = e.clientX;
      const startY = e.clientY;
      const origCol = w.col || 1;
      const origRow = w.row || 1;

      const onMove = ev => {
        const dCol = Math.round((ev.clientX - startX) / (colWidth + 12));
        const dRow = Math.round((ev.clientY - startY) / (rowHeight + 12));
        const nextCol = Math.max(1, Math.min(13 - (w.w || 6), origCol + dCol));
        const nextRow = Math.max(1, origRow + dRow);
        if (nextCol !== w.col || nextRow !== w.row) {
          updateWidget(wid, { col: nextCol, row: nextRow }, true);
          const card = canvas.querySelector(`[data-widget-id="${wid}"]`);
          if (card) {
            card.style.gridColumn = `${nextCol} / span ${w.w || 6}`;
            card.style.gridRow = `${nextRow} / span ${w.h || 2}`;
          }
        }
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setStatus(`Moved "${w.title}" to Col ${w.col}, Row ${w.row}.`);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  });

  canvas.querySelectorAll('[data-resize-handle]').forEach(handle => {
    handle.addEventListener('mousedown', e => {
      e.preventDefault();
      e.stopPropagation();
      const wid = handle.dataset.resizeHandle;
      const pg = getActiveReportPage();
      const w = pg?.widgets.find(x => x.id === wid);
      if (!w) return;

      const rect = canvas.getBoundingClientRect();
      const colWidth = (rect.width - 11 * 12) / 12;
      const rowHeight = 148;
      const startX = e.clientX;
      const startY = e.clientY;
      const origW = w.w || 6;
      const origH = w.h || 2;

      const onMove = ev => {
        const dW = Math.round((ev.clientX - startX) / (colWidth + 12));
        const dH = Math.round((ev.clientY - startY) / (rowHeight + 12));
        const nextW = Math.max(2, Math.min(13 - (w.col || 1), origW + dW));
        const nextH = Math.max(1, Math.min(6, origH + dH));
        if (nextW !== w.w || nextH !== w.h) {
          updateWidget(wid, { w: nextW, h: nextH }, true);
          const card = canvas.querySelector(`[data-widget-id="${wid}"]`);
          if (card) {
            card.style.gridColumn = `${w.col || 1} / span ${nextW}`;
            card.style.gridRow = `${w.row || 1} / span ${nextH}`;
          }
        }
      };

      const onUp = () => {
        window.removeEventListener('mousemove', onMove);
        window.removeEventListener('mouseup', onUp);
        setStatus(`Resized "${w.title}" to ${w.w} cols × ${w.h} rows.`);
      };
      window.addEventListener('mousemove', onMove);
      window.addEventListener('mouseup', onUp);
    });
  });
}

function renderPageTabs(setStatus) {
  const container = $('pageTabsList');
  container.innerHTML = state.report.pages.map(pg => `
    <div class="page-tab ${pg.id === state.report.activePageId ? 'active' : ''}" data-page-id="${pg.id}">
      <span class="page-tab-name" title="Double-click to rename">${esc(pg.name)}</span>
      ${state.report.pages.length > 1 ? `<button class="page-tab-del" data-del-page="${pg.id}" title="Delete page">×</button>` : ''}
    </div>
  `).join('');

  container.querySelectorAll('.page-tab').forEach(tab => {
    tab.addEventListener('click', e => {
      if (e.target.closest('.page-tab-del')) return;
      selectReportPage(tab.dataset.pageId);
    });
    tab.addEventListener('dblclick', () => {
      const pg = state.report.pages.find(p => p.id === tab.dataset.pageId);
      const next = prompt('Rename report page:', pg?.name || '');
      if (next) {
        renameReportPage(tab.dataset.pageId, next);
        setStatus(`Renamed page to "${next}".`);
      }
    });
  });

  container.querySelectorAll('.page-tab-del').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      deleteReportPage(btn.dataset.delPage);
    });
  });
}

function renderVisualBuilderPane(setStatus) {
  const pane = $('visualBuilderBody');
  const w = getSelectedWidget();
  if (!w) {
    pane.innerHTML = '<div class="muted-empty">Click any visual on the canvas to edit its chart type, field wells, aggregation, and filter.</div>';
    return;
  }

  const ds = w.datasetId ? state.datasets.find(d => d.id === w.datasetId) : getActiveDataset();
  const cols = ds?.columns || [];
  const prof = ds?.profile?.columns || {};

  const colOpts = (selected, includeNone = false, noneLabel = '(None)') => {
    const base = includeNone ? `<option value="">${noneLabel}</option>` : '';
    return base + cols.map(c => `<option value="${esc(c)}" ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');
  };

  const valOpts = `<option value="__count__" ${w.value === '__count__' ? 'selected' : ''}>Row Count</option>` + colOpts(w.value, false);

  pane.innerHTML = `
    <div>
      <div class="well-label">Visual Type</div>
      <div class="vis-type-grid">
        ${VISUAL_TYPES.map(vt => `
          <button type="button" class="vis-type-btn ${w.type === vt.type ? 'active' : ''}" data-vis-type="${vt.type}">${vt.label}</button>
        `).join('')}
      </div>
    </div>

    <label class="field-label">Title
      <input id="vbTitle" type="text" class="text-input" value="${esc(w.title)}">
    </label>

    <label class="field-label">Dataset
      <select id="vbDataset" class="select-sm" style="height:28px;width:100%">
        ${state.datasets.map(d => `<option value="${d.id}" ${d.id === ds?.id ? 'selected' : ''}>${esc(d.name)}</option>`).join('')}
      </select>
    </label>

    ${w.type !== 'kpi' && w.type !== 'table' ? `
      <label class="field-label">${w.type === 'scatter' ? 'X-Axis' : w.type === 'matrix' ? 'Rows' : 'Axis'}
        <select id="vbAxis" class="select-sm" style="height:28px;width:100%">${colOpts(w.axis, true, '(Select field)')}</select>
      </label>` : ''}

    ${w.type === 'matrix' || w.type === 'scatter' ? `
      <label class="field-label">${w.type === 'matrix' ? 'Columns (optional)' : 'Color By (optional)'}
        <select id="vbLegend" class="select-sm" style="height:28px;width:100%">${colOpts(w.legend, true, '(None)')}</select>
      </label>` : ''}

    ${w.type !== 'table' && w.type !== 'slicer' ? `
      <div class="form-row-2">
        <label class="field-label">${w.type === 'scatter' ? 'Y-Axis' : 'Values'}
          <select id="vbValue" class="select-sm" style="height:28px;width:100%">${valOpts}</select>
        </label>
        <label class="field-label">Aggregate
          <select id="vbAgg" class="select-sm" style="height:28px;width:100%">
            <option value="sum" ${w.aggregation === 'sum' ? 'selected' : ''}>Sum</option>
            <option value="avg" ${w.aggregation === 'avg' ? 'selected' : ''}>Average</option>
            <option value="count" ${w.aggregation === 'count' ? 'selected' : ''}>Count</option>
            <option value="countDistinct" ${w.aggregation === 'countDistinct' ? 'selected' : ''}>Distinct</option>
            <option value="min" ${w.aggregation === 'min' ? 'selected' : ''}>Min</option>
            <option value="max" ${w.aggregation === 'max' ? 'selected' : ''}>Max</option>
          </select>
        </label>
      </div>` : ''}

    ${w.type !== 'kpi' && w.type !== 'table' && w.type !== 'scatter' && w.type !== 'slicer' ? `
      <div class="form-row-2">
        <label class="field-label">Sort
          <select id="vbSort" class="select-sm" style="height:28px;width:100%">
            <option value="value_desc" ${w.sortBy === 'value_desc' ? 'selected' : ''}>Value ↓</option>
            <option value="value_asc" ${w.sortBy === 'value_asc' ? 'selected' : ''}>Value ↑</option>
            <option value="label_asc" ${w.sortBy === 'label_asc' ? 'selected' : ''}>Label A→Z</option>
          </select>
        </label>
        <label class="field-label">Top N
          <select id="vbTopN" class="select-sm" style="height:28px;width:100%">
            <option value="5" ${w.topN === 5 ? 'selected' : ''}>Top 5</option>
            <option value="6" ${w.topN === 6 ? 'selected' : ''}>Top 6</option>
            <option value="10" ${w.topN === 10 ? 'selected' : ''}>Top 10</option>
            <option value="20" ${w.topN === 20 ? 'selected' : ''}>Top 20</option>
            <option value="0" ${w.topN === 0 ? 'selected' : ''}>All</option>
          </select>
        </label>
      </div>` : ''}

    <div class="vb-filter-box">
      <div class="well-label">Visual Filter</div>
      <select id="vbFilterCol" class="select-sm" style="height:26px;width:100%;margin-bottom:5px;">
        ${colOpts(w.filterCol, true, '(No filter)')}
      </select>
      <div class="form-row-2">
        <select id="vbFilterOp" class="select-sm" style="height:26px;width:100%">
          <option value="equals" ${w.filterOp === 'equals' ? 'selected' : ''}>Equals</option>
          <option value="not_equals" ${w.filterOp === 'not_equals' ? 'selected' : ''}>Not equals</option>
          <option value="contains" ${w.filterOp === 'contains' ? 'selected' : ''}>Contains</option>
          <option value="gt" ${w.filterOp === 'gt' ? 'selected' : ''}>&gt;</option>
          <option value="lt" ${w.filterOp === 'lt' ? 'selected' : ''}>&lt;</option>
        </select>
        <input id="vbFilterVal" type="text" class="text-input" style="height:26px;padding:2px 6px;" placeholder="Value" value="${esc(w.filterVal || '')}">
      </div>
    </div>

    <div>
      <div class="well-label">Quick-Assign Fields (click)</div>
      <div class="vb-fields-chips">
        ${cols.map(c => {
          const t = prof[c]?.type || 'text';
          return `<button type="button" class="insert-chip vb-field-chip" data-col="${esc(c)}" title="Click to assign to Axis/Values"><span class="type-tag type-${t}">${formatTypeShort(t)}</span> ${esc(c)}</button>`;
        }).join('')}
      </div>
    </div>
  `;

  pane.querySelectorAll('[data-vis-type]').forEach(btn => {
    btn.addEventListener('click', () => {
      updateWidget(w.id, { type: btn.dataset.visType });
      setStatus(`Changed visual type to ${btn.dataset.visType}.`);
    });
  });

  $('vbTitle').addEventListener('input', e => {
    updateWidget(w.id, { title: e.target.value }, true);
    const titleEl = document.querySelector(`[data-widget-id="${w.id}"] .widget-title`);
    if (titleEl) titleEl.textContent = e.target.value;
  });

  $('vbDataset').addEventListener('change', e => {
    const nextDs = state.datasets.find(d => d.id === e.target.value);
    updateWidget(w.id, {
      datasetId: e.target.value,
      axis: nextDs?.columns[0] || '',
      legend: '',
      value: '__count__',
      filterCol: '',
      filterVal: '',
    });
  });

  $('vbAxis')?.addEventListener('change', e => updateWidget(w.id, { axis: e.target.value }));
  $('vbLegend')?.addEventListener('change', e => updateWidget(w.id, { legend: e.target.value }));
  $('vbValue')?.addEventListener('change', e => updateWidget(w.id, { value: e.target.value }));
  $('vbAgg')?.addEventListener('change', e => updateWidget(w.id, { aggregation: e.target.value }));
  $('vbSort')?.addEventListener('change', e => updateWidget(w.id, { sortBy: e.target.value }));
  $('vbTopN')?.addEventListener('change', e => updateWidget(w.id, { topN: Number(e.target.value) }));

  $('vbFilterCol').addEventListener('change', e => updateWidget(w.id, { filterCol: e.target.value }));
  $('vbFilterOp').addEventListener('change', e => updateWidget(w.id, { filterOp: e.target.value }));
  $('vbFilterVal').addEventListener('input', e => updateWidget(w.id, { filterVal: e.target.value }));

  pane.querySelectorAll('.vb-field-chip').forEach(chip => {
    chip.addEventListener('click', () => {
      const col = chip.dataset.col;
      const t = prof[col]?.type || 'text';
      if (['integer', 'float', 'currency', 'percentage'].includes(t)) {
        updateWidget(w.id, { value: col });
      } else {
        updateWidget(w.id, { axis: col });
      }
    });
  });
}
