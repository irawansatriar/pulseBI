// Shared Power Query-style modal builders for Milestone 2 transform steps.

import { compileFormula } from './transforms.js';
import { addStep, getActiveDataset, state } from './store.js';
import { openModal, closeModal } from './modals.js';

const $ = id => document.getElementById(id);

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function colOptions(cols, selected = '') {
  return cols.map(c => `<option value="${esc(c)}" ${c === selected ? 'selected' : ''}>${esc(c)}</option>`).join('');
}

let activeApplyFn = null;

export function initTransformModal() {
  $('btnTransformApply').addEventListener('click', () => {
    const errEl = $('transformModalError');
    errEl.classList.add('hidden');
    if (!activeApplyFn) return;
    try {
      const step = activeApplyFn();
      if (!step) return;
      addStep(step);
      closeModal('transformModal');
      activeApplyFn = null;
      return step;
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    }
  });
}

function showModal(title, bodyHtml, onApply, applyLabel = 'Apply Step') {
  $('transformModalTitle').textContent = title;
  $('transformModalBody').innerHTML = bodyHtml;
  $('transformModalError').classList.add('hidden');
  $('btnTransformApply').textContent = applyLabel;
  activeApplyFn = onApply;
  openModal('transformModal');
}

export function openFilterModal(onDone) {
  const ds = getActiveDataset();
  if (!ds) return;
  const defCol = state.selectedColumn && ds.columns.includes(state.selectedColumn) ? state.selectedColumn : ds.columns[0];

  showModal('Filter Rows', `
    <div class="form-row-2">
      <label class="field-label">Column
        <select id="tmCol" class="select-sm" style="height:32px;width:100%">${colOptions(ds.columns, defCol)}</select>
      </label>
      <label class="field-label">Condition
        <select id="tmOp" class="select-sm" style="height:32px;width:100%">
          <option value="contains">Contains</option>
          <option value="not_contains">Does not contain</option>
          <option value="equals">Equals (=)</option>
          <option value="not_equals">Not equals (!=)</option>
          <option value="starts_with">Starts with</option>
          <option value="ends_with">Ends with</option>
          <option value="gt">Greater than (&gt;)</option>
          <option value="gte">Greater or equal (&gt;=)</option>
          <option value="lt">Less than (&lt;)</option>
          <option value="lte">Less or equal (&lt;=)</option>
          <option value="between">Between (inclusive)</option>
          <option value="is_null">Is null / blank</option>
          <option value="not_null">Is not null / blank</option>
        </select>
      </label>
    </div>
    <div class="form-row-2" id="tmValWrap">
      <label class="field-label">Value
        <input id="tmVal1" type="text" class="text-input" placeholder="e.g. North or 500">
      </label>
      <label class="field-label hidden" id="tmVal2Wrap">And
        <input id="tmVal2" type="text" class="text-input" placeholder="Upper bound">
      </label>
    </div>
  `, () => {
    const column = $('tmCol').value;
    const operator = $('tmOp').value;
    const value = $('tmVal1').value;
    const value2 = $('tmVal2').value;
    if (!['is_null', 'not_null'].includes(operator) && value.trim() === '') {
      throw new Error('Enter a filter value.');
    }
    if (operator === 'between' && value2.trim() === '') {
      throw new Error('Enter an upper bound value.');
    }
    const labelMap = {
      contains: 'contains', not_contains: '!contains', equals: '=', not_equals: '!=',
      starts_with: 'starts with', ends_with: 'ends with', gt: '>', gte: '>=', lt: '<', lte: '<=',
      between: 'between', is_null: 'is blank', not_null: 'not blank',
    };
    const label = operator === 'between'
      ? `Filter ${column} ${labelMap[operator]} ${value} & ${value2}`
      : ['is_null', 'not_null'].includes(operator)
        ? `Filter ${column} ${labelMap[operator]}`
        : `Filter ${column} ${labelMap[operator]} "${value}"`;
    onDone?.(label);
    return { type: 'filter', label, column, operator, value, value2 };
  });

  $('tmOp').addEventListener('change', e => {
    const op = e.target.value;
    $('tmValWrap').classList.toggle('hidden', op === 'is_null' || op === 'not_null');
    $('tmVal2Wrap').classList.toggle('hidden', op !== 'between');
  });
}

export function openSortModal(onDone) {
  const ds = getActiveDataset();
  if (!ds) return;
  const defCol = state.selectedColumn && ds.columns.includes(state.selectedColumn) ? state.selectedColumn : ds.columns[0];
  showModal('Sort Rows', `
    <div class="form-row-2">
      <label class="field-label">Column
        <select id="tmCol" class="select-sm" style="height:32px;width:100%">${colOptions(ds.columns, defCol)}</select>
      </label>
      <label class="field-label">Order
        <select id="tmDir" class="select-sm" style="height:32px;width:100%">
          <option value="asc">Ascending (A→Z / Low→High)</option>
          <option value="desc">Descending (Z→A / High→Low)</option>
        </select>
      </label>
    </div>
  `, () => {
    const column = $('tmCol').value;
    const direction = $('tmDir').value;
    const label = `Sort ${column} (${direction === 'asc' ? 'ASC' : 'DESC'})`;
    onDone?.(label);
    return { type: 'sort', label, column, direction };
  });
}

export function openFillNullModal(onDone) {
  const ds = getActiveDataset();
  if (!ds) return;
  const defCol = state.selectedColumn && ds.columns.includes(state.selectedColumn) ? state.selectedColumn : ds.columns[0];
  showModal('Fill Missing / Null Values', `
    <div class="form-row-2">
      <label class="field-label">Column
        <select id="tmCol" class="select-sm" style="height:32px;width:100%">${colOptions(ds.columns, defCol)}</select>
      </label>
      <label class="field-label">Fill Strategy
        <select id="tmStrat" class="select-sm" style="height:32px;width:100%">
          <option value="custom">Custom value</option>
          <option value="zero">0 (Zero)</option>
          <option value="mean">Column mean (average)</option>
          <option value="median">Column median</option>
          <option value="forward">Fill down (previous row)</option>
          <option value="backward">Fill up (next row)</option>
        </select>
      </label>
    </div>
    <label class="field-label" id="tmCustomWrap">Replacement Value
      <input id="tmVal" type="text" class="text-input" placeholder="e.g. Unknown or Unassigned">
    </label>
  `, () => {
    const column = $('tmCol').value;
    const strategy = $('tmStrat').value;
    const value = $('tmVal').value;
    if (strategy === 'custom' && value === '') throw new Error('Enter a replacement value.');
    const label = `Fill nulls in ${column} (${strategy === 'custom' ? `"${value}"` : strategy})`;
    onDone?.(label);
    return { type: 'fillNull', label, column, strategy, value };
  });

  $('tmStrat').addEventListener('change', e => {
    $('tmCustomWrap').classList.toggle('hidden', e.target.value !== 'custom');
  });
}

export function openReplaceModal(onDone) {
  const ds = getActiveDataset();
  if (!ds) return;
  const defCol = state.selectedColumn && ds.columns.includes(state.selectedColumn) ? state.selectedColumn : ds.columns[0];
  showModal('Find & Replace Values', `
    <div class="form-row-2">
      <label class="field-label">Column
        <select id="tmCol" class="select-sm" style="height:32px;width:100%">${colOptions(ds.columns, defCol)}</select>
      </label>
      <label class="field-label">Match Mode
        <select id="tmMode" class="select-sm" style="height:32px;width:100%">
          <option value="substring">Substring (anywhere in cell)</option>
          <option value="exact">Exact cell match</option>
        </select>
      </label>
    </div>
    <div class="form-row-2">
      <label class="field-label">Find
        <input id="tmFind" type="text" class="text-input" placeholder="Text to find">
      </label>
      <label class="field-label">Replace With
        <input id="tmRep" type="text" class="text-input" placeholder="Leave blank to remove">
      </label>
    </div>
  `, () => {
    const column = $('tmCol').value;
    const mode = $('tmMode').value;
    const find = $('tmFind').value;
    const replaceWith = $('tmRep').value;
    if (!find) throw new Error('Enter text to find.');
    const label = `Replace "${find}" → "${replaceWith}" in ${column}`;
    onDone?.(label);
    return { type: 'replace', label, column, mode, find, replaceWith };
  });
}

export function openCaseModal(onDone) {
  const ds = getActiveDataset();
  if (!ds) return;
  const defCol = state.selectedColumn && ds.columns.includes(state.selectedColumn) ? state.selectedColumn : ds.columns[0];
  showModal('Transform Text Case', `
    <div class="form-row-2">
      <label class="field-label">Column
        <select id="tmCol" class="select-sm" style="height:32px;width:100%">${colOptions(ds.columns, defCol)}</select>
      </label>
      <label class="field-label">Format
        <select id="tmCase" class="select-sm" style="height:32px;width:100%">
          <option value="upper">UPPERCASE</option>
          <option value="lower">lowercase</option>
          <option value="title">Title Case</option>
        </select>
      </label>
    </div>
  `, () => {
    const column = $('tmCol').value;
    const mode = $('tmCase').value;
    const label = `${mode.toUpperCase()} case: ${column}`;
    onDone?.(label);
    return { type: 'case', label, column, mode };
  });
}

export function openSplitModal(onDone) {
  const ds = getActiveDataset();
  if (!ds) return;
  const defCol = state.selectedColumn && ds.columns.includes(state.selectedColumn) ? state.selectedColumn : ds.columns[0];
  showModal('Split Column', `
    <div class="form-row-3">
      <label class="field-label">Column
        <select id="tmCol" class="select-sm" style="height:32px;width:100%">${colOptions(ds.columns, defCol)}</select>
      </label>
      <label class="field-label">Delimiter
        <input id="tmDelim" type="text" class="text-input" value=" " placeholder="Space, -, ,, /">
      </label>
      <label class="field-label">Max Parts
        <input id="tmParts" type="number" class="text-input" min="2" max="8" value="2">
      </label>
    </div>
    <label class="field-label">Output column names (comma-separated, optional)
      <input id="tmNames" type="text" class="text-input" placeholder="e.g. FirstName, LastName">
    </label>
    <label class="check-chip"><input id="tmDropOrig" type="checkbox"> Remove original column</label>
  `, () => {
    const column = $('tmCol').value;
    const delimiter = $('tmDelim').value;
    if (!delimiter) throw new Error('Enter a delimiter.');
    const parts = Math.max(2, Math.min(8, Number($('tmParts').value) || 2));
    const newNames = $('tmNames').value.split(',').map(s => s.trim()).filter(Boolean);
    const dropOriginal = $('tmDropOrig').checked;
    const label = `Split ${column} by "${delimiter}" → ${parts} cols`;
    onDone?.(label);
    return { type: 'split', label, column, delimiter, parts, newNames, dropOriginal };
  });
}

export function openMergeModal(onDone) {
  const ds = getActiveDataset();
  if (!ds) return;
  showModal('Merge Columns', `
    <div class="field-label">Select columns to combine (in order)</div>
    <div class="check-grid" id="tmColChecks">
      ${ds.columns.map(c => `<label class="check-chip"><input type="checkbox" value="${esc(c)}"> ${esc(c)}</label>`).join('')}
    </div>
    <div class="form-row-2">
      <label class="field-label">Separator
        <input id="tmSep" type="text" class="text-input" value=" - ">
      </label>
      <label class="field-label">New Column Name
        <input id="tmNewName" type="text" class="text-input" placeholder="e.g. Region - Category">
      </label>
    </div>
    <label class="check-chip"><input id="tmDropOrig" type="checkbox"> Remove original columns</label>
  `, () => {
    const columns = Array.from($('tmColChecks').querySelectorAll('input:checked')).map(i => i.value);
    if (columns.length < 2) throw new Error('Select at least 2 columns.');
    const separator = $('tmSep').value;
    const newName = $('tmNewName').value.trim();
    if (!newName) throw new Error('Enter a name for the merged column.');
    const dropOriginals = $('tmDropOrig').checked;
    const label = `Merge ${columns.join(' + ')} → ${newName}`;
    onDone?.(label);
    return { type: 'merge', label, columns, separator, newName, dropOriginals };
  });
}

export function openDropColsModal(onDone) {
  const ds = getActiveDataset();
  if (!ds) return;
  showModal('Drop Columns', `
    <p class="field-hint">Select columns to remove from the transformed table:</p>
    <div class="check-grid" id="tmColChecks">
      ${ds.columns.map(c => `<label class="check-chip"><input type="checkbox" value="${esc(c)}"> ${esc(c)}</label>`).join('')}
    </div>
  `, () => {
    const columns = Array.from($('tmColChecks').querySelectorAll('input:checked')).map(i => i.value);
    if (!columns.length) throw new Error('Select at least one column to drop.');
    if (columns.length >= ds.columns.length) throw new Error('Cannot drop every column.');
    const label = `Drop ${columns.length} col(s): ${columns.slice(0, 2).join(', ')}${columns.length > 2 ? '…' : ''}`;
    onDone?.(label);
    return { type: 'removeColumn', label, columns };
  });
}

export function openFormulaModal(onDone) {
  const ds = getActiveDataset();
  if (!ds) return;

  showModal('Add Calculated Column (fx)', `
    <label class="field-label">New Column Name
      <input id="tmNewName" type="text" class="text-input" placeholder="e.g. MarginPct or Tier">
    </label>
    <label class="field-label">Formula
      <textarea id="tmFormula" class="textarea-input" rows="3" placeholder="e.g. ROUND(([Revenue] - [Cost]) / [Revenue] * 100, 1)"></textarea>
    </label>
    <div>
      <div class="hint-text" style="margin-bottom:5px;font-weight:600;">Click to insert column:</div>
      <div class="chip-insert-row" id="tmColChips">
        ${ds.columns.map(c => `<button type="button" class="insert-chip" data-ins="[${esc(c)}]">[${esc(c)}]</button>`).join('')}
      </div>
    </div>
    <p class="field-hint">
      Operators: <code>+ - * / % = != &lt; &lt;= &gt; &gt;= AND OR</code> · Functions: <code>IF(cond, a, b)</code>, <code>ROUND(x, d)</code>, <code>ABS</code>, <code>MIN</code>, <code>MAX</code>, <code>UPPER</code>, <code>LOWER</code>, <code>CONCAT</code>, <code>COALESCE</code>, <code>LEN</code>
    </p>
    <div id="tmFormulaPreview" class="formula-preview">Live preview will appear here...</div>
  `, () => {
    const newName = $('tmNewName').value.trim();
    const formula = $('tmFormula').value.trim();
    if (!newName) throw new Error('Enter a name for the new column.');
    if (!formula) throw new Error('Enter a formula expression.');
    compileFormula(formula); // validate before applying
    const label = `fx ${newName} = ${formula}`;
    onDone?.(`Added calculated column "${newName}".`);
    return { type: 'calculated', label, newName, formula };
  }, 'Add Column');

  const input = $('tmFormula');
  const preview = $('tmFormulaPreview');
  const updatePreview = () => {
    const expr = input.value.trim();
    if (!expr) { preview.textContent = 'Live preview will appear here...'; return; }
    try {
      const fn = compileFormula(expr);
      const samples = ds.rows.slice(0, 3).map((r, i) => `Row ${i + 1}: ${fn(r)}`);
      preview.textContent = samples.join('   |   ');
      preview.style.color = 'var(--success)';
    } catch (err) {
      preview.textContent = `⚠ ${err.message}`;
      preview.style.color = 'var(--danger)';
    }
  };
  input.addEventListener('input', updatePreview);

  $('tmColChips').querySelectorAll('.insert-chip').forEach(btn => {
    btn.addEventListener('click', () => {
      const ins = btn.dataset.ins;
      const start = input.selectionStart ?? input.value.length;
      const end = input.selectionEnd ?? input.value.length;
      input.value = input.value.slice(0, start) + ins + input.value.slice(end);
      input.focus();
      input.selectionStart = input.selectionEnd = start + ins.length;
      updatePreview();
    });
  });
}

export function openGroupByModal(onDone) {
  const ds = getActiveDataset();
  if (!ds) return;
  const numCols = ds.columns.filter(c => ['integer', 'float', 'currency', 'percentage'].includes(ds.profile.columns[c]?.type));
  const defaultAggCol = numCols[0] || ds.columns[0];

  const makeAggRowHtml = (agg = 'sum', col = defaultAggCol, alias = '') => `
    <div class="agg-row">
      <select class="select-sm agg-fn" style="height:30px">
        <option value="sum" ${agg === 'sum' ? 'selected' : ''}>Sum</option>
        <option value="avg" ${agg === 'avg' ? 'selected' : ''}>Average</option>
        <option value="count" ${agg === 'count' ? 'selected' : ''}>Count Rows</option>
        <option value="countDistinct" ${agg === 'countDistinct' ? 'selected' : ''}>Count Distinct</option>
        <option value="min" ${agg === 'min' ? 'selected' : ''}>Min</option>
        <option value="max" ${agg === 'max' ? 'selected' : ''}>Max</option>
      </select>
      <select class="select-sm agg-col" style="height:30px">${colOptions(ds.columns, col)}</select>
      <input type="text" class="text-input agg-alias" style="height:30px" placeholder="Output name (auto)" value="${esc(alias)}">
      <button type="button" class="icon-btn agg-del" title="Remove">×</button>
    </div>
  `;

  showModal('Group By & Aggregate', `
    <div class="field-label">Group By Columns</div>
    <div class="check-grid" id="tmGroupChecks">
      ${ds.columns.map((c, idx) => `<label class="check-chip"><input type="checkbox" value="${esc(c)}" ${idx === 0 ? '' : ''}> ${esc(c)}</label>`).join('')}
    </div>
    <div style="display:flex;align-items:center;justify-content:space-between;">
      <span class="field-label">Aggregations</span>
      <button type="button" id="tmAddAgg" class="btn btn-secondary btn-sm">+ Add Aggregation</button>
    </div>
    <div id="tmAggRows" class="agg-rows">
      ${makeAggRowHtml('sum', defaultAggCol)}
    </div>
    <p class="field-hint">Tip: Click <strong>Save Copy</strong> afterward if you want to keep both the raw and summarized tables.</p>
  `, () => {
    const groupColumns = Array.from($('tmGroupChecks').querySelectorAll('input:checked')).map(i => i.value);
    if (!groupColumns.length) throw new Error('Select at least one Group By column.');
    const aggregations = Array.from($('tmAggRows').querySelectorAll('.agg-row')).map(row => ({
      agg: row.querySelector('.agg-fn').value,
      column: row.querySelector('.agg-col').value,
      alias: row.querySelector('.agg-alias').value.trim(),
    }));
    if (!aggregations.length) throw new Error('Add at least one aggregation.');
    const label = `Group by ${groupColumns.join(', ')} (${aggregations.length} agg)`;
    onDone?.(label);
    return { type: 'groupBy', label, groupColumns, aggregations };
  }, 'Group Table');

  const bindDel = () => {
    $('tmAggRows').querySelectorAll('.agg-del').forEach(btn => {
      btn.onclick = () => { if ($('tmAggRows').children.length > 1) btn.closest('.agg-row').remove(); };
    });
  };
  bindDel();
  $('tmAddAgg').addEventListener('click', () => {
    $('tmAggRows').insertAdjacentHTML('beforeend', makeAggRowHtml('count', defaultAggCol));
    bindDel();
  });
}

export function openJoinModal(onDone) {
  const ds = getActiveDataset();
  if (!ds) return;
  const others = state.datasets.filter(d => d.id !== ds.id);
  if (!others.length) {
    showModal('Join / Merge Tables', `
      <p class="muted-empty" style="padding:4px 0;">
        Load at least one additional table first (using <strong>Get Data</strong>, <strong>Paste Data</strong>, <strong>Samples</strong>, or <strong>+</strong> in the Datasets pane) to join it with <strong>${esc(ds.name)}</strong>.
      </p>
    `, () => {
      $('transformModal').classList.add('hidden');
      activeApplyFn = null;
      return null;
    }, 'OK');
    return;
  }

  const firstOther = others[0];
  showModal(`Join / Merge "${ds.name}"`, `
    <div class="form-row-2">
      <label class="field-label">Right Table
        <select id="tmRightDs" class="select-sm" style="height:32px;width:100%">
          ${others.map(o => `<option value="${o.id}">${esc(o.name)} (${o.rows.length} rows)</option>`).join('')}
        </select>
      </label>
      <label class="field-label">Join Type
        <select id="tmJoinType" class="select-sm" style="height:32px;width:100%">
          <option value="left">Left Outer (keep all left rows)</option>
          <option value="inner">Inner (matching rows only)</option>
          <option value="right">Right Outer (keep all right rows)</option>
          <option value="full">Full Outer (all rows from both)</option>
        </select>
      </label>
    </div>
    <div class="form-row-2">
      <label class="field-label">Left Key (${esc(ds.name)})
        <select id="tmLeftKey" class="select-sm" style="height:32px;width:100%">${colOptions(ds.columns)}</select>
      </label>
      <label class="field-label">Right Key
        <select id="tmRightKey" class="select-sm" style="height:32px;width:100%">${colOptions(firstOther.columns)}</select>
      </label>
    </div>
    <label class="field-label">Collision Suffix (optional)
      <input id="tmSuffix" type="text" class="text-input" placeholder="e.g. _right">
    </label>
    <div id="tmJoinPreview" class="formula-preview"></div>
  `, () => {
    const rightDatasetId = $('tmRightDs').value;
    const rightDs = state.datasets.find(d => d.id === rightDatasetId);
    const joinType = $('tmJoinType').value;
    const leftKey = $('tmLeftKey').value;
    const rightKey = $('tmRightKey').value;
    const suffix = $('tmSuffix').value.trim();
    const label = `${joinType.toUpperCase()} join ${rightDs.name} on ${leftKey}=${rightKey}`;
    onDone?.(label);
    return { type: 'join', label, rightDatasetId, joinType, leftKey, rightKey, suffix };
  }, 'Join Tables');

  const updateJoinPreview = () => {
    const rightDs = state.datasets.find(d => d.id === $('tmRightDs').value);
    if (!rightDs) return;
    const lk = $('tmLeftKey').value;
    const rk = $('tmRightKey').value;
    const rSet = new Set(rightDs.rows.map(r => String(r[rk] ?? '').trim().toLowerCase()));
    const matches = ds.rows.filter(r => rSet.has(String(r[lk] ?? '').trim().toLowerCase())).length;
    $('tmJoinPreview').textContent = `Estimated matches: ${matches.toLocaleString()} / ${ds.rows.length.toLocaleString()} left rows match "${rk}" in "${rightDs.name}".`;
  };

  $('tmRightDs').addEventListener('change', () => {
    const rightDs = state.datasets.find(d => d.id === $('tmRightDs').value);
    if (rightDs) $('tmRightKey').innerHTML = colOptions(rightDs.columns);
    updateJoinPreview();
  });
  $('tmLeftKey').addEventListener('change', updateJoinPreview);
  $('tmRightKey').addEventListener('change', updateJoinPreview);
  updateJoinPreview();
}
