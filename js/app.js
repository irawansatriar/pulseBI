import {
  formatCompact,
  formatTypeShort,
  formatValue,
  isNumericType,
  matrixToTable,
  parseExcelFile,
  parseTextInput,
  toNumber,
} from './parser.js';
import { getSampleDataset } from './samples.js';
import { initReportEvents, renderReportView } from './reportUi.js';
import {
  addDataset,
  addStep,
  clearSteps,
  duplicateActiveAsNewTable,
  getActiveDataset,
  loadProjectData,
  moveStep,
  notify,
  redetectAllTypes,
  removeDataset,
  removeStep,
  renameColumn,
  selectDataset,
  serializeProject,
  setColumnTypeOverride,
  setHeaderRow,
  setView,
  state,
  toggleStep,
  subscribe,
} from './store.js';
import {
  initTransformModal,
  openCaseModal,
  openDropColsModal,
  openFillNullModal,
  openFilterModal,
  openFormulaModal,
  openGroupByModal,
  openJoinModal,
  openMergeModal,
  openReplaceModal,
  openSortModal,
  openSplitModal,
} from './transformModals.js';

const $ = id => document.getElementById(id);

let pendingExcelSheets = [];

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function setStatus(msg) {
  $('statusMessage').textContent = msg;
}

function openModal(id) {
  $(id).classList.remove('hidden');
}

function closeModal(id) {
  $(id).classList.add('hidden');
}

// ---------- File & Input Handling ----------

async function handleFiles(files) {
  if (!files || !files.length) return;
  for (const file of files) {
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    const baseName = file.name.replace(/\.[^.]+$/, '');
    try {
      setStatus(`Reading ${file.name}...`);
      if (['xlsx', 'xls', 'ods'].includes(ext)) {
        const sheets = await parseExcelFile(file);
        if (sheets.length === 1) {
          const s = sheets[0];
          const table = matrixToTable(s.matrix);
          addDataset({ name: s.name, format: 'Excel', detail: s.sheetName, matrix: s.matrix, ...table });
          setStatus(`Loaded "${s.name}" (${table.rows.length} rows, ${table.columns.length} columns).`);
        } else if (sheets.length > 1) {
          pendingExcelSheets = sheets;
          const container = $('sheetCheckboxes');
          container.innerHTML = sheets.map((s, idx) => `
            <div class="sheet-option">
              <label>
                <input type="checkbox" value="${idx}" ${idx === 0 ? 'checked' : ''}>
                <span>${esc(s.sheetName)}</span>
              </label>
              <span class="hint-text">${s.rowCount} rows · ${s.colCount} cols</span>
            </div>
          `).join('');
          openModal('sheetModal');
          setStatus(`Workbook has ${sheets.length} sheets — select which to import.`);
        }
      } else {
        const text = await file.text();
        if (file.name.endsWith('.pulsebi.json')) {
          loadProjectData(JSON.parse(text));
          setStatus(`Loaded project "${file.name}".`);
          continue;
        }
        const parsed = parseTextInput(text, baseName, ext);
        addDataset(parsed);
        setStatus(`Auto-detected ${parsed.format} (${parsed.detail}): ${parsed.rows.length} rows × ${parsed.columns.length} cols.`);
      }
    } catch (err) {
      setStatus(`Failed to load ${file.name}: ${err.message}`);
      alert(`Could not parse "${file.name}":\n${err.message}`);
    }
  }
}

async function handlePasteImport() {
  const errEl = $('pasteError');
  errEl.classList.add('hidden');
  const raw = $('pasteTextarea').value;
  const name = $('pasteNameInput').value.trim() || 'Pasted Data';
  try {
    const parsed = parseTextInput(raw, name);
    addDataset(parsed);
    $('pasteTextarea').value = '';
    $('pasteNameInput').value = '';
    closeModal('pasteModal');
    setStatus(`Imported "${parsed.name}" as ${parsed.format} (${parsed.rows.length} rows).`);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

async function handleUrlImport() {
  const errEl = $('urlError');
  errEl.classList.add('hidden');
  const url = $('urlInput').value.trim();
  if (!url) {
    errEl.textContent = 'Enter a valid URL.';
    errEl.classList.remove('hidden');
    return;
  }
  const btn = $('btnUrlImport');
  btn.disabled = true;
  btn.textContent = 'Fetching...';
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    const text = await res.text();
    const fallbackName = url.split('/').filter(Boolean).pop()?.split('?')[0]?.replace(/\.[^.]+$/, '') || 'URL Dataset';
    const name = $('urlNameInput').value.trim() || fallbackName;
    const ext = url.toLowerCase().includes('.csv') ? 'csv' : url.toLowerCase().includes('.json') ? 'json' : '';
    const parsed = parseTextInput(text, name, ext);
    parsed.detail = `From URL · ${parsed.detail}`;
    addDataset(parsed);
    closeModal('urlModal');
    setStatus(`Fetched "${parsed.name}" (${parsed.rows.length} rows).`);
  } catch (err) {
    errEl.textContent = `Fetch failed: ${err.message}. Check that the URL allows browser CORS.`;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Fetch & Auto-Detect';
  }
}

function exportActiveCsv() {
  const ds = getActiveDataset();
  if (!ds) return;
  const escCsv = val => {
    const s = String(val ?? '');
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [
    ds.columns.map(escCsv).join(','),
    ...ds.rows.map(r => ds.columns.map(c => escCsv(r[c])).join(',')),
  ];
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${ds.name.replace(/[^a-z0-9_\-]+/gi, '_')}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  setStatus(`Exported "${ds.name}.csv" (${ds.rows.length} rows).`);
}

// ---------- Rendering ----------

function render() {
  const ds = getActiveDataset();
  const hasData = Boolean(ds);

  $('emptyState').classList.toggle('hidden', hasData);
  $('viewData').classList.toggle('hidden', !hasData || state.view !== 'data');
  $('viewTransform').classList.toggle('hidden', !hasData || state.view !== 'transform');
  $('viewReport').classList.toggle('hidden', !hasData || state.view !== 'report');
  $('btnExportJson').disabled = !hasData;
  $('btnSaveProject').disabled = !hasData;

  document.querySelectorAll('.rail-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.view === state.view);
  });

  $('projectBadge').textContent = hasData ? `${ds.name} · ${ds.rows.length.toLocaleString()} rows` : 'No dataset loaded';
  $('statusSheetInfo').textContent = hasData ? `${ds.format}${ds.detail ? ` · ${ds.detail}` : ''}` : '';

  const isReport = hasData && state.view === 'report';
  document.querySelector('.fields-section').classList.toggle('hidden', isReport);
  $('columnInspector').classList.toggle('hidden', isReport);
  $('visualBuilderPane').classList.toggle('hidden', !isReport);

  renderDatasetsList();
  if (!isReport) {
    renderFieldsList(ds);
    renderColumnInspector(ds);
  }

  if (!hasData) return;
  if (state.view === 'data') renderDataView(ds);
  if (state.view === 'transform') renderTransformView(ds);
  if (state.view === 'report') renderReportView(setStatus);
}

function renderDatasetsList() {
  const el = $('datasetsList');
  if (!state.datasets.length) {
    el.innerHTML = '<div class="muted-empty">No tables loaded yet.</div>';
    return;
  }
  el.innerHTML = state.datasets.map(d => `
    <div class="dataset-item ${d.id === state.activeDatasetId ? 'active' : ''}" data-ds-id="${d.id}">
      <div class="dataset-item-info">
        <div class="dataset-item-name" title="${esc(d.name)}">${esc(d.name)}</div>
        <div class="dataset-item-meta">${esc(d.format)} · ${d.rows.length.toLocaleString()}×${d.columns.length}</div>
      </div>
      <button class="icon-btn ds-delete" data-del-id="${d.id}" title="Remove table">×</button>
    </div>
  `).join('');

  el.querySelectorAll('.dataset-item').forEach(item => {
    item.addEventListener('click', e => {
      if (e.target.closest('.ds-delete')) return;
      selectDataset(item.dataset.dsId);
    });
  });
  el.querySelectorAll('.ds-delete').forEach(btn => {
    btn.addEventListener('click', e => {
      e.stopPropagation();
      removeDataset(btn.dataset.delId);
    });
  });
}

function renderFieldsList(ds) {
  const el = $('fieldsList');
  if (!ds) {
    $('fieldsCount').textContent = '0';
    el.innerHTML = '<div class="muted-empty">Upload data to inspect fields.</div>';
    return;
  }
  $('fieldsCount').textContent = String(ds.columns.length);
  el.innerHTML = ds.columns.map(col => {
    const p = ds.profile.columns[col];
    return `
      <div class="field-item ${state.selectedColumn === col ? 'selected' : ''}" data-col="${esc(col)}">
        <div class="field-item-left">
          <span class="type-tag type-${p.type}">${formatTypeShort(p.type)}</span>
          <span class="field-item-name" title="${esc(col)}">${esc(col)}</span>
        </div>
        ${p.nullCount > 0 ? `<span class="field-null-flag" title="${p.nullCount} missing">${p.nullCount}∅</span>` : ''}
      </div>
    `;
  }).join('');

  el.querySelectorAll('.field-item').forEach(item => {
    item.addEventListener('click', () => {
      state.selectedColumn = item.dataset.col;
      render();
    });
  });
}

function renderColumnInspector(ds) {
  const body = $('inspectorBody');
  if (!ds || !state.selectedColumn || !ds.profile.columns[state.selectedColumn]) {
    body.innerHTML = '<div class="muted-empty">Select a column header or field to inspect distribution, stats, and override type.</div>';
    return;
  }
  const p = ds.profile.columns[state.selectedColumn];
  const types = ['auto', 'text', 'category', 'integer', 'float', 'currency', 'percentage', 'date', 'datetime', 'boolean', 'id', 'email', 'url'];
  const typeOptions = types.map(t => {
    const selected = (!p.isOverridden && t === 'auto') || (p.isOverridden && p.type === t);
    const label = t === 'auto' ? `Auto (${p.inferredType})` : t;
    return `<option value="${t}" ${selected ? 'selected' : ''}>${esc(label)}</option>`;
  }).join('');

  let statsHtml = `
    <div class="stat-tile"><span>Valid</span><strong>${p.validCount.toLocaleString()}</strong></div>
    <div class="stat-tile"><span>Missing</span><strong>${p.nullCount.toLocaleString()} (${p.nullPct.toFixed(1)}%)</strong></div>
    <div class="stat-tile"><span>Unique</span><strong>${p.uniqueCount.toLocaleString()}</strong></div>
    <div class="stat-tile"><span>Uniqueness</span><strong>${p.uniquePct.toFixed(0)}%</strong></div>
  `;

  if (p.stats && p.stats.sum !== undefined) {
    statsHtml += `
      <div class="stat-tile"><span>Sum</span><strong>${formatCompact(p.stats.sum)}</strong></div>
      <div class="stat-tile"><span>Mean</span><strong>${formatCompact(p.stats.mean)}</strong></div>
      <div class="stat-tile"><span>Min</span><strong>${formatCompact(p.stats.min)}</strong></div>
      <div class="stat-tile"><span>Max</span><strong>${formatCompact(p.stats.max)}</strong></div>
    `;
  } else if (p.stats && p.stats.minDate) {
    statsHtml += `
      <div class="stat-tile"><span>Earliest</span><strong>${p.stats.minDate.toISOString().slice(0, 10)}</strong></div>
      <div class="stat-tile"><span>Latest</span><strong>${p.stats.maxDate.toISOString().slice(0, 10)}</strong></div>
    `;
  }

  const distHtml = p.topValues.map(tv => `
    <div class="dist-row">
      <div class="dist-label-row">
        <span class="dist-label" title="${esc(tv.value)}">${esc(tv.value)}</span>
        <span>${tv.count} (${tv.pct.toFixed(0)}%)</span>
      </div>
      <div class="dist-track"><div class="dist-fill" style="width:${Math.max(2, tv.pct).toFixed(1)}%"></div></div>
    </div>
  `).join('');

  body.innerHTML = `
    <label class="field-label">Column Name
      <input id="inspectorRenameInput" type="text" class="text-input" value="${esc(p.name)}">
    </label>
    <label class="field-label">Data Type
      <select id="inspectorTypeSelect" class="select-sm" style="height:30px;width:100%">${typeOptions}</select>
    </label>
    <div class="inspector-grid">${statsHtml}</div>
    ${distHtml ? `<div><div style="font-size:10.5px;font-weight:700;color:var(--text-muted);text-transform:uppercase;margin-bottom:6px;">Top Values</div><div class="dist-list">${distHtml}</div></div>` : ''}
  `;

  $('inspectorTypeSelect').addEventListener('change', e => {
    setColumnTypeOverride(p.name, e.target.value);
    setStatus(`Updated "${p.name}" type to ${e.target.value}.`);
  });

  const renameInput = $('inspectorRenameInput');
  const commitRename = () => {
    const val = renameInput.value.trim();
    if (val && val !== p.name) {
      if (renameColumn(p.name, val)) {
        setStatus(`Renamed column "${p.name}" → "${val}".`);
      } else {
        renameInput.value = p.name;
      }
    }
  };
  renameInput.addEventListener('blur', commitRename);
  renameInput.addEventListener('keydown', e => { if (e.key === 'Enter') renameInput.blur(); });
}

function getFilteredSortedRows(ds) {
  let rows = ds.rows;
  const q = state.searchQuery.trim().toLowerCase();
  if (q) {
    rows = rows.filter(r => ds.columns.some(c => String(r[c] ?? '').toLowerCase().includes(q)));
  }
  if (state.sortCol && ds.columns.includes(state.sortCol)) {
    const col = state.sortCol;
    const isNum = isNumericType(ds.profile.columns[col].type);
    const dir = state.sortDir === 'asc' ? 1 : -1;
    rows = [...rows].sort((a, b) => {
      if (isNum) {
        const na = toNumber(a[col]) ?? -Infinity;
        const nb = toNumber(b[col]) ?? -Infinity;
        return (na - nb) * dir;
      }
      return String(a[col] ?? '').localeCompare(String(b[col] ?? '')) * dir;
    });
  }
  return rows;
}

function renderDataView(ds) {
  const { profile } = ds;
  const qualityClass = profile.qualityScore >= 95 ? 'badge-good' : 'badge-warn';
  $('datasetSummaryMeta').innerHTML = `
    <span class="badge badge-accent">${esc(ds.format)}</span>
    <span class="badge badge-muted">${profile.rowCount.toLocaleString()} rows</span>
    <span class="badge badge-muted">${profile.columnCount} cols</span>
    <span class="badge ${qualityClass}">${profile.qualityScore}% valid</span>
    ${profile.duplicateRows > 0 ? `<span class="badge badge-warn">${profile.duplicateRows} duplicate${profile.duplicateRows === 1 ? '' : 's'}</span>` : ''}
  `;

  // Header row override selector
  const hrSelect = $('headerRowSelect');
  if (ds.matrix && ds.matrix.length > 0) {
    const maxOpts = Math.min(ds.matrix.length, 8);
    hrSelect.disabled = false;
    hrSelect.innerHTML = Array.from({ length: maxOpts }, (_, i) => `<option value="${i}" ${i === ds.headerRowIdx ? 'selected' : ''}>Row ${i + 1}</option>`).join('');
  } else {
    hrSelect.disabled = true;
    hrSelect.innerHTML = '<option>Row 1</option>';
  }

  // Recommendations strip
  const strip = $('insightsStrip');
  if (profile.recommendations.length) {
    strip.innerHTML = `<span class="hint-text" style="flex:0 0 auto;font-weight:700;">Auto-detected visuals:</span>` +
      profile.recommendations.map(rec => `
        <button class="insight-chip" data-go-report="1" title="${esc(rec.reason)}">
          <strong>${esc(rec.kind.toUpperCase())}</strong>
          <span>${esc(rec.title)}</span>
        </button>
      `).join('');
    strip.querySelectorAll('[data-go-report]').forEach(btn => {
      btn.addEventListener('click', () => setView('report'));
    });
  } else {
    strip.innerHTML = '<span class="hint-text">Load numeric or category columns to get auto-suggested visuals.</span>';
  }

  // Rows + Pagination
  const filtered = getFilteredSortedRows(ds);
  const totalPages = Math.max(1, Math.ceil(filtered.length / state.pageSize));
  if (state.page > totalPages) state.page = totalPages;
  const start = (state.page - 1) * state.pageSize;
  const slice = filtered.slice(start, start + state.pageSize);

  $('dataGridHead').innerHTML = `<tr>
    <th>#</th>
    ${ds.columns.map(col => {
      const p = profile.columns[col];
      const validPct = p.count ? (p.validCount / p.count) * 100 : 100;
      const nullPct = 100 - validPct;
      const isSort = state.sortCol === col;
      const arrow = isSort ? (state.sortDir === 'asc' ? '▲' : '▼') : '';
      return `
        <th class="${state.selectedColumn === col ? 'selected-col' : ''}" data-col="${esc(col)}" title="Click to inspect; double-click to sort">
          <div class="th-inner">
            <div class="th-top">
              <div class="th-name-wrap">
                <span class="type-tag type-${p.type}">${formatTypeShort(p.type)}</span>
                <span class="th-title">${esc(col)}</span>
              </div>
              <span class="sort-indicator">${arrow}</span>
            </div>
            <div class="quality-bar">
              <div class="q-valid" style="width:${validPct.toFixed(1)}%"></div>
              <div class="q-null" style="width:${nullPct.toFixed(1)}%"></div>
            </div>
            <div class="th-stats">
              <span>${p.uniqueCount} distinct</span>
              <span>${p.nullCount ? `${p.nullCount} null` : 'clean'}</span>
            </div>
          </div>
        </th>`;
    }).join('')}
  </tr>`;

  $('dataGridBody').innerHTML = slice.map((r, i) => `
    <tr>
      <td class="row-num">${start + i + 1}</td>
      ${ds.columns.map(col => {
        const p = profile.columns[col];
        const raw = r[col];
        const isEmpty = raw === null || raw === undefined || String(raw).trim() === '';
        const isNum = isNumericType(p.type);
        const selClass = state.selectedColumn === col ? 'selected-col' : '';
        if (isEmpty) return `<td class="null-cell ${selClass}">null</td>`;
        const display = formatValue(raw, p.type);
        return `<td class="${isNum ? 'num-cell' : ''} ${selClass}" title="${esc(display)}">${esc(display)}</td>`;
      }).join('')}
    </tr>
  `).join('');

  $('dataGridHead').querySelectorAll('th[data-col]').forEach(th => {
    th.addEventListener('click', () => {
      const col = th.dataset.col;
      if (state.selectedColumn === col) {
        state.sortCol = col;
        state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
      } else {
        state.selectedColumn = col;
      }
      render();
    });
  });

  $('tableRowStatus').textContent = `Showing ${filtered.length ? start + 1 : 0}–${Math.min(start + state.pageSize, filtered.length)} of ${filtered.length.toLocaleString()} rows`;
  $('pageIndicator').textContent = `Page ${state.page} / ${totalPages}`;
  $('btnPrevPage').disabled = state.page <= 1;
  $('btnNextPage').disabled = state.page >= totalPages;
}

function renderTransformView(ds) {
  const rows = ds.rows.slice(0, 100);
  $('transformGridHead').innerHTML = `<tr><th>#</th>${ds.columns.map(c => {
    const p = ds.profile.columns[c];
    return `<th style="padding:8px 9px;"><span class="type-tag type-${p.type}">${formatTypeShort(p.type)}</span> ${esc(c)}</th>`;
  }).join('')}</tr>`;
  $('transformGridBody').innerHTML = rows.map((r, i) => `
    <tr>
      <td class="row-num">${i + 1}</td>
      ${ds.columns.map(c => {
        const p = ds.profile.columns[c];
        const raw = r[c];
        const isEmpty = raw === null || raw === undefined || String(raw).trim() === '';
        if (isEmpty) return '<td class="null-cell">null</td>';
        return `<td class="${isNumericType(p.type) ? 'num-cell' : ''}" title="${esc(raw)}">${esc(formatValue(raw, p.type))}</td>`;
      }).join('')}
    </tr>
  `).join('');

  $('transformStatus').textContent = `Showing ${rows.length} of ${ds.rows.length.toLocaleString()} rows × ${ds.columns.length} cols`;
  const rowDiff = ds.rows.length - ds.baseRows.length;
  const colDiff = ds.columns.length - ds.baseColumns.length;
  $('transformDelta').textContent = `Source: ${ds.baseRows.length.toLocaleString()}×${ds.baseColumns.length} (${rowDiff >= 0 ? '+' : ''}${rowDiff} rows, ${colDiff >= 0 ? '+' : ''}${colDiff} cols)`;
  $('stepsCount').textContent = String(ds.steps.length);

  const list = $('appliedStepsList');
  const sourceItem = `<div class="step-item"><div class="step-main"><div class="step-info"><strong>Source</strong><small>${esc(ds.format)} · ${ds.baseRows.length.toLocaleString()} rows × ${ds.baseColumns.length} cols</small></div></div></div>`;
  const stepItems = ds.steps.map((s, idx) => {
    const meta = ds.stepMeta?.[s.id] || {};
    const isOff = s.enabled === false;
    const hasErr = Boolean(meta.error);
    return `
      <div class="step-item ${isOff ? 'disabled' : ''} ${hasErr ? 'has-error' : ''}">
        <div class="step-main">
          <input type="checkbox" class="step-toggle" data-step-id="${s.id}" ${isOff ? '' : 'checked'} title="Enable/disable step">
          <div class="step-info">
            <strong>${esc(s.label)}</strong>
            <small>${esc(s.type)}${meta.rowCount !== undefined ? ` · ${meta.rowCount.toLocaleString()}×${meta.colCount}` : ''}</small>
            ${hasErr ? `<div class="step-error-msg">⚠ ${esc(meta.error)}</div>` : ''}
          </div>
        </div>
        <div class="step-controls">
          <button class="icon-btn step-up" data-step-id="${s.id}" ${idx === 0 ? 'disabled' : ''} title="Move up">↑</button>
          <button class="icon-btn step-down" data-step-id="${s.id}" ${idx === ds.steps.length - 1 ? 'disabled' : ''} title="Move down">↓</button>
          <button class="icon-btn step-remove" data-step-id="${s.id}" title="Remove step">×</button>
        </div>
      </div>`;
  }).join('');
  list.innerHTML = sourceItem + stepItems;

  list.querySelectorAll('.step-toggle').forEach(cb => {
    cb.addEventListener('change', () => toggleStep(cb.dataset.stepId));
  });
  list.querySelectorAll('.step-up').forEach(btn => {
    btn.addEventListener('click', () => moveStep(btn.dataset.stepId, -1));
  });
  list.querySelectorAll('.step-down').forEach(btn => {
    btn.addEventListener('click', () => moveStep(btn.dataset.stepId, 1));
  });
  list.querySelectorAll('.step-remove').forEach(btn => {
    btn.addEventListener('click', () => removeStep(btn.dataset.stepId));
  });
}

// ---------- Wire Events ----------

function bindEvents() {
  subscribe(render);

  const openPicker = () => $('fileInput').click();
  $('btnUpload').addEventListener('click', openPicker);
  $('btnEmptyUpload').addEventListener('click', openPicker);
  $('btnAddDatasetSide').addEventListener('click', openPicker);
  $('fileInput').addEventListener('change', e => {
    handleFiles(e.target.files);
    e.target.value = '';
  });

  // Paste & URL Modals
  $('btnPasteModal').addEventListener('click', () => openModal('pasteModal'));
  $('btnEmptyPaste').addEventListener('click', () => openModal('pasteModal'));
  $('btnPasteImport').addEventListener('click', handlePasteImport);

  $('btnUrlModal').addEventListener('click', () => openModal('urlModal'));
  $('btnUrlImport').addEventListener('click', handleUrlImport);

  $('btnSheetImport').addEventListener('click', () => {
    const checked = Array.from($('sheetCheckboxes').querySelectorAll('input:checked')).map(i => Number(i.value));
    if (!checked.length) return;
    for (const idx of checked) {
      const s = pendingExcelSheets[idx];
      const table = matrixToTable(s.matrix);
      addDataset({ name: s.name, format: 'Excel', detail: s.sheetName, matrix: s.matrix, ...table });
    }
    pendingExcelSheets = [];
    closeModal('sheetModal');
    setStatus(`Imported ${checked.length} Excel sheet(s).`);
  });

  document.querySelectorAll('[data-close]').forEach(btn => {
    btn.addEventListener('click', () => closeModal(btn.dataset.close));
  });
  document.querySelectorAll('.modal').forEach(modal => {
    modal.addEventListener('click', e => { if (e.target === modal) modal.classList.add('hidden'); });
  });

  // Samples dropdown
  $('btnSamplesToggle').addEventListener('click', e => {
    e.stopPropagation();
    $('samplesMenu').classList.toggle('hidden');
  });
  document.addEventListener('click', () => $('samplesMenu').classList.add('hidden'));
  $('samplesMenu').querySelectorAll('button[data-sample]').forEach(btn => {
    btn.addEventListener('click', () => {
      const sample = getSampleDataset(btn.dataset.sample);
      addDataset(sample);
      setStatus(`Loaded sample dataset "${sample.name}" (${sample.rows.length} rows).`);
    });
  });
  $('btnEmptySample').addEventListener('click', () => {
    const sample = getSampleDataset('retail');
    addDataset(sample);
    setStatus(`Loaded sample dataset "${sample.name}" (${sample.rows.length} rows).`);
  });

  // View Switching
  document.querySelectorAll('.rail-btn').forEach(btn => {
    btn.addEventListener('click', () => setView(btn.dataset.view));
  });
  $('btnOpenReportQuick').addEventListener('click', () => setView('report'));
  initReportEvents(setStatus);

  // Data controls
  $('headerRowSelect').addEventListener('change', e => {
    setHeaderRow(Number(e.target.value));
    setStatus(`Set header row to Row ${Number(e.target.value) + 1} and re-profiled columns.`);
  });
  $('dataSearchInput').addEventListener('input', e => {
    state.searchQuery = e.target.value;
    state.page = 1;
    render();
  });
  $('btnRedetect').addEventListener('click', () => {
    redetectAllTypes();
    setStatus('Re-ran automatic type detection for all columns.');
  });
  $('btnPrevPage').addEventListener('click', () => { if (state.page > 1) { state.page--; render(); } });
  $('btnNextPage').addEventListener('click', () => { state.page++; render(); });

  // Transform pipeline controls (Milestone 2)
  initTransformModal();
  $('btnStepTrim').addEventListener('click', () => { addStep('trim', 'Trim Whitespace'); setStatus('Added step: Trim Whitespace.'); });
  $('btnStepDedup').addEventListener('click', () => { addStep('dedup', 'Remove Duplicates'); setStatus('Added step: Remove Duplicates.'); });
  $('btnStepDropEmpty').addEventListener('click', () => { addStep('dropEmpty', 'Drop Null Rows'); setStatus('Added step: Drop Null Rows.'); });
  $('btnStepReset').addEventListener('click', () => { clearSteps(); setStatus('Cleared all transform steps.'); });

  $('btnOpenFilter').addEventListener('click', () => openFilterModal(msg => setStatus(`Applied: ${msg}`)));
  $('btnOpenSort').addEventListener('click', () => openSortModal(msg => setStatus(`Applied: ${msg}`)));
  $('btnOpenFillNull').addEventListener('click', () => openFillNullModal(msg => setStatus(`Applied: ${msg}`)));
  $('btnOpenReplace').addEventListener('click', () => openReplaceModal(msg => setStatus(`Applied: ${msg}`)));
  $('btnOpenCase').addEventListener('click', () => openCaseModal(msg => setStatus(`Applied: ${msg}`)));
  $('btnOpenSplit').addEventListener('click', () => openSplitModal(msg => setStatus(`Applied: ${msg}`)));
  $('btnOpenMerge').addEventListener('click', () => openMergeModal(msg => setStatus(`Applied: ${msg}`)));
  $('btnOpenDropCols').addEventListener('click', () => openDropColsModal(msg => setStatus(`Applied: ${msg}`)));
  $('btnOpenFormula').addEventListener('click', () => openFormulaModal(msg => setStatus(msg)));
  $('btnOpenGroupBy').addEventListener('click', () => openGroupByModal(msg => setStatus(`Applied: ${msg}`)));
  $('btnOpenJoin').addEventListener('click', () => openJoinModal(msg => setStatus(`Applied: ${msg}`)));
  $('btnSaveAsTable').addEventListener('click', () => {
    const copy = duplicateActiveAsNewTable();
    if (copy) setStatus(`Saved transformed copy as "${copy.name}" (${copy.rows.length} rows).`);
  });

  // Export, Project Save/Load & Theme
  $('btnExportJson').addEventListener('click', exportActiveCsv);
  $('btnSaveProject').addEventListener('click', () => {
    const proj = serializeProject();
    const blob = new Blob([JSON.stringify(proj, null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `pulsebi-project-${new Date().toISOString().slice(0, 10)}.pulsebi.json`;
    a.click();
    URL.revokeObjectURL(a.href);
    setStatus('Saved full project (.pulsebi.json).');
  });
  $('btnLoadProject').addEventListener('click', () => $('projectFileInput').click());
  $('projectFileInput').addEventListener('change', async e => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const proj = JSON.parse(await file.text());
      loadProjectData(proj);
      setStatus(`Loaded project "${file.name}".`);
    } catch (err) {
      alert(`Could not load project: ${err.message}`);
    }
  });
  $('btnThemeToggle').addEventListener('click', () => {
    const next = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
    document.body.dataset.theme = next;
  });

  // Global drag-and-drop
  let dragDepth = 0;
  window.addEventListener('dragenter', e => {
    e.preventDefault();
    dragDepth++;
    $('dragOverlay').classList.remove('hidden');
  });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('dragleave', () => {
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0) $('dragOverlay').classList.add('hidden');
  });
  window.addEventListener('drop', e => {
    e.preventDefault();
    dragDepth = 0;
    $('dragOverlay').classList.add('hidden');
    if (e.dataTransfer?.files?.length) {
      handleFiles(e.dataTransfer.files);
    }
  });

  // Chart hover tooltip delegation
  const tip = $('chartTooltip');
  document.addEventListener('mousemove', e => {
    const target = e.target.closest?.('.chart-hover');
    if (target && target.dataset.tip) {
      tip.textContent = target.dataset.tip;
      tip.style.left = `${e.clientX + 12}px`;
      tip.style.top = `${e.clientY + 12}px`;
      tip.classList.remove('hidden');
    } else {
      tip.classList.add('hidden');
    }
  });

  render();
}

bindEvents();
