// Zero-dependency responsive SVG & HTML visual renderer for all 10 Power BI-style widget types.

import { formatCompact, formatValue, isNumericType, toDate, toNumber } from './parser.js';

const PALETTES = {
  gold: ['#e5b800', '#2563eb', '#059669', '#7c3aed', '#ea580c', '#0891b2', '#db2777', '#65a30d'],
  ocean: ['#0284c7', '#2563eb', '#0d9488', '#4f46e5', '#06b6d4', '#3b82f6', '#6366f1', '#14b8a6'],
  emerald: ['#059669', '#10b981', '#0d9488', '#65a30d', '#0284c7', '#84cc16', '#14b8a6', '#16a34a'],
  sunset: ['#ea580c', '#e11d48', '#d97706', '#9333ea', '#f59e0b', '#dc2626', '#db2777', '#c2410c'],
  mono: ['#1e293b', '#475569', '#64748b', '#94a3b8', '#334155', '#0f172a', '#cbd5e1', '#4b5563'],
};

let activePalette = PALETTES.gold;

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function applyWidgetFilter(rows, widget, crossFilters = {}, dataset) {
  let out = rows;
  if (widget.filterCol && widget.filterVal) {
    const col = widget.filterCol;
    const op = widget.filterOp || 'equals';
    const q = String(widget.filterVal).trim().toLowerCase();
    const qNum = toNumber(widget.filterVal);

    out = out.filter(r => {
      const raw = r[col];
      const s = String(raw ?? '').trim().toLowerCase();
      if (op === 'contains') return s.includes(q);
      if (op === 'not_equals') return s !== q;
      if (op === 'gt' || op === 'lt') {
        const n = toNumber(raw);
        if (n === null || qNum === null) return false;
        return op === 'gt' ? n > qNum : n < qNum;
      }
      return s === q;
    });
  }

  for (const [srcId, cf] of Object.entries(crossFilters || {})) {
    if (srcId === widget.id) continue;
    if (cf.datasetId && widget.datasetId && cf.datasetId !== widget.datasetId) continue;
    if (!cf.col || !cf.values?.length) continue;
    const allowed = new Set(cf.values.map(v => String(v).trim().toLowerCase()));
    const dateColumn = ['date', 'datetime'].includes(dataset?.profile?.columns[cf.col]?.type);
    out = out.filter(r => {
      const raw = (String(r[cf.col] ?? '').trim() || '(Blank)').toLowerCase();
      if (allowed.has(raw)) return true;
      const date = dateColumn ? toDate(r[cf.col]) : null;
      const month = date ? `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}` : '';
      return Boolean(month && allowed.has(month));
    });
  }
  return out;
}

function aggregateValues(rows, col, agg = 'sum') {
  if (agg === 'count' || col === '__count__') return rows.length;
  if (agg === 'countDistinct') {
    return new Set(rows.map(r => String(r[col] ?? '').trim()).filter(Boolean)).size;
  }
  const nums = rows.map(r => toNumber(r[col])).filter(n => n !== null);
  if (!nums.length) return 0;
  if (agg === 'sum') return nums.reduce((a, b) => a + b, 0);
  if (agg === 'avg') return nums.reduce((a, b) => a + b, 0) / nums.length;
  if (agg === 'min') return Math.min(...nums);
  if (agg === 'max') return Math.max(...nums);
  return 0;
}

function groupAndAggregate(rows, dimCol, valCol, agg, sortBy = 'value_desc', topN = 10, isDateAxis = false) {
  const buckets = new Map();
  for (const r of rows) {
    let key;
    if (isDateAxis) {
      const d = toDate(r[dimCol]);
      key = d ? `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}` : (String(r[dimCol] ?? '').trim() || '(Blank)');
    } else {
      key = String(r[dimCol] ?? '').trim() || '(Blank)';
    }
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(r);
  }

  let items = Array.from(buckets.entries()).map(([label, grpRows]) => ({
    label,
    value: aggregateValues(grpRows, valCol, agg),
  }));

  if (sortBy === 'label_asc') items.sort((a, b) => a.label.localeCompare(b.label));
  else if (sortBy === 'value_asc') items.sort((a, b) => a.value - b.value);
  else items.sort((a, b) => b.value - a.value);

  if (topN > 0 && items.length > topN) items = items.slice(0, topN);
  return items;
}

function formatMetric(val, isCurrency, isPercent) {
  const prefix = isCurrency ? '$' : '';
  const suffix = isPercent ? '%' : '';
  return `${prefix}${formatCompact(val)}${suffix}`;
}

export function renderWidgetContent(widget, dataset, options = {}) {
  if (!dataset || !dataset.rows.length) {
    return '<div class="muted-empty">No dataset rows available for this visual.</div>';
  }

  activePalette = PALETTES[options.palette] || PALETTES.gold;
  const crossFilters = options.crossFilters || {};

  if (widget.type === 'slicer') {
    return renderSlicerHtml(dataset.rows, widget, crossFilters[widget.id]?.values || []);
  }

  const rows = applyWidgetFilter(dataset.rows, widget, crossFilters, dataset);
  if (!rows.length) {
    return '<div class="muted-empty">No rows match the active filters.</div>';
  }

  const prof = dataset.profile?.columns || {};
  const valType = widget.value === '__count__' ? 'integer' : (prof[widget.value]?.type || 'float');
  const isCurrency = valType === 'currency' && widget.aggregation !== 'count' && widget.aggregation !== 'countDistinct';
  const isPercent = valType === 'percentage' && widget.aggregation !== 'count' && widget.aggregation !== 'countDistinct';
  const isDateAxis = Boolean(widget.axis && prof[widget.axis] && (prof[widget.axis].type === 'date' || prof[widget.axis].type === 'datetime'));

  switch (widget.type) {
    case 'slicer':
      return renderSlicerHtml(rows, widget, crossFilters[widget.id]?.values || []);
    case 'kpi':
      return renderKpiWidget(rows, widget, isCurrency, isPercent);
    case 'bar':
      return renderBarSvg(rows, widget, isCurrency, isPercent, isDateAxis);
    case 'column':
      return renderColumnSvg(rows, widget, isCurrency, isPercent, isDateAxis);
    case 'line':
    case 'area':
      return renderLineAreaSvg(rows, widget, isCurrency, isPercent, isDateAxis, widget.type === 'area');
    case 'donut':
    case 'pie':
      return renderPieDonutSvg(rows, widget, isCurrency, isPercent, widget.type === 'donut');
    case 'scatter':
      return renderScatterSvg(rows, widget);
    case 'matrix':
      return renderMatrixHtml(rows, widget, isCurrency, isPercent);
    case 'table':
      return renderTableHtml(rows, dataset, widget);
    default:
      return renderBarSvg(rows, widget, isCurrency, isPercent, isDateAxis);
  }
}

function renderKpiWidget(rows, widget, isCurrency, isPercent) {
  const val = aggregateValues(rows, widget.value, widget.aggregation || 'sum');
  const formatted = formatMetric(val, isCurrency, isPercent);
  const sub = `${rows.length.toLocaleString()} rows · ${(widget.aggregation || 'sum').toUpperCase()}`;
  return `
    <div class="widget-kpi">
      <div class="widget-kpi-val">${esc(formatted)}</div>
      <div class="widget-kpi-sub">${esc(sub)}</div>
    </div>`;
}

function renderBarSvg(rows, widget, isCurrency, isPercent, isDateAxis) {
  if (!widget.axis) return '<div class="muted-empty">Assign an Axis field.</div>';
  const data = groupAndAggregate(rows, widget.axis, widget.value, widget.aggregation, widget.sortBy, widget.topN || 10, isDateAxis);
  if (!data.length) return '<div class="muted-empty">No data.</div>';

  const W = 520;
  const H = Math.max(190, data.length * 26 + 24);
  const padL = 118;
  const padR = 68;
  const padT = 8;
  const barH = 17;
  const gap = 9;
  const maxVal = Math.max(...data.map(d => Math.abs(d.value)), 1);
  const plotW = W - padL - padR;

  const bars = data.map((d, i) => {
    const y = padT + i * (barH + gap);
    const w = Math.max(2, (Math.max(0, d.value) / maxVal) * plotW);
    const color = activePalette[i % activePalette.length];
    const shortLabel = d.label.length > 15 ? d.label.slice(0, 14) + '…' : d.label;
    const valStr = formatMetric(d.value, isCurrency, isPercent);
    return `
      <g class="chart-hover cross-filter-target" data-cf-col="${esc(widget.axis)}" data-cf-val="${esc(d.label)}" data-tip="${esc(d.label)}: ${esc(valStr)} (click to filter)">
        <text x="${padL - 8}" y="${y + barH / 2 + 4}" text-anchor="end" font-size="11" fill="currentColor" opacity="0.82">${esc(shortLabel)}</text>
        <rect x="${padL}" y="${y}" width="${w.toFixed(1)}" height="${barH}" rx="4" fill="${color}" opacity="0.92"/>
        <text x="${padL + w + 6}" y="${y + barH / 2 + 4}" font-size="11" font-weight="600" fill="currentColor" opacity="0.88">${esc(valStr)}</text>
      </g>`;
  }).join('');

  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Bar chart">${bars}</svg>`;
}

function renderColumnSvg(rows, widget, isCurrency, isPercent, isDateAxis) {
  if (!widget.axis) return '<div class="muted-empty">Assign an Axis field.</div>';
  const data = groupAndAggregate(rows, widget.axis, widget.value, widget.aggregation, widget.sortBy, widget.topN || 10, isDateAxis);
  if (!data.length) return '<div class="muted-empty">No data.</div>';

  const W = 520;
  const H = 225;
  const padL = 56;
  const padR = 14;
  const padT = 18;
  const padB = 38;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxVal = Math.max(...data.map(d => d.value), 1);
  const slotW = plotW / data.length;
  const barW = Math.min(42, slotW * 0.66);

  const grid = [0, 0.5, 1].map(t => {
    const y = padT + plotH - t * plotH;
    return `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="currentColor" opacity="0.1" stroke-dasharray="3,3"/>
      <text x="${padL - 6}" y="${y + 4}" text-anchor="end" font-size="10" fill="currentColor" opacity="0.6">${esc(formatMetric(maxVal * t, isCurrency, isPercent))}</text>`;
  }).join('');

  const cols = data.map((d, i) => {
    const bh = Math.max(2, (Math.max(0, d.value) / maxVal) * plotH);
    const x = padL + i * slotW + (slotW - barW) / 2;
    const y = padT + plotH - bh;
    const color = activePalette[i % activePalette.length];
    const shortLabel = d.label.length > 10 ? d.label.slice(0, 9) + '…' : d.label;
    const valStr = formatMetric(d.value, isCurrency, isPercent);
    return `
      <g class="chart-hover cross-filter-target" data-cf-col="${esc(widget.axis)}" data-cf-val="${esc(d.label)}" data-tip="${esc(d.label)}: ${esc(valStr)} (click to filter)">
        <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${bh.toFixed(1)}" rx="4" fill="${color}" opacity="0.92"/>
        <text x="${(x + barW / 2).toFixed(1)}" y="${H - 12}" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.72">${esc(shortLabel)}</text>
      </g>`;
  }).join('');

  return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Column chart">${grid}${cols}</svg>`;
}

function renderLineAreaSvg(rows, widget, isCurrency, isPercent, isDateAxis, fillArea) {
  if (!widget.axis) return '<div class="muted-empty">Assign an Axis field.</div>';
  const data = groupAndAggregate(rows, widget.axis, widget.value, widget.aggregation, widget.sortBy || 'label_asc', widget.topN || 24, isDateAxis);
  if (data.length < 2) return renderColumnSvg(rows, widget, isCurrency, isPercent, isDateAxis);

  const W = 520;
  const H = 225;
  const padL = 58;
  const padR = 16;
  const padT = 18;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;
  const maxVal = Math.max(...data.map(d => d.value), 1);

  const pts = data.map((d, i) => ({
    x: padL + (i / (data.length - 1)) * plotW,
    y: padT + plotH - (Math.max(0, d.value) / maxVal) * plotH,
    ...d,
  }));

  const linePath = pts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const areaPath = `${linePath} L${pts[pts.length - 1].x.toFixed(1)},${padT + plotH} L${pts[0].x.toFixed(1)},${padT + plotH} Z`;
  const strokeColor = fillArea ? activePalette[2] : activePalette[1];

  const gridLines = [0, 0.5, 1].map(t => {
    const y = padT + plotH - t * plotH;
    return `
      <line x1="${padL}" y1="${y}" x2="${W - padR}" y2="${y}" stroke="currentColor" opacity="0.1" stroke-dasharray="3,3"/>
      <text x="${padL - 8}" y="${y + 4}" text-anchor="end" font-size="10" fill="currentColor" opacity="0.6">${esc(formatMetric(maxVal * t, isCurrency, isPercent))}</text>`;
  }).join('');

  const step = Math.max(1, Math.ceil(pts.length / 7));
  const xLabels = pts.map((p, i) => {
    if (i % step !== 0 && i !== pts.length - 1) return '';
    const txt = p.label.length > 10 ? p.label.slice(0, 9) + '…' : p.label;
    return `<text x="${p.x}" y="${H - 10}" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.65">${esc(txt)}</text>`;
  }).join('');

  const dots = pts.map(p => `
    <circle class="chart-hover" cx="${p.x}" cy="${p.y}" r="4" fill="${strokeColor}" stroke="#fff" stroke-width="1.5"
      data-tip="${esc(p.label)}: ${esc(formatMetric(p.value, isCurrency, isPercent))}"/>
  `).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Trend chart">
      ${gridLines}
      <path d="${areaPath}" fill="${strokeColor}" opacity="${fillArea ? 0.24 : 0.1}"/>
      <path d="${linePath}" fill="none" stroke="${strokeColor}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>
      ${xLabels}
      ${dots}
    </svg>`;
}

function renderPieDonutSvg(rows, widget, isCurrency, isPercent, isDonut) {
  if (!widget.axis) return '<div class="muted-empty">Assign an Axis field.</div>';
  const top = groupAndAggregate(rows, widget.axis, widget.value, widget.aggregation, 'value_desc', widget.topN || 6, false);
  if (!top.length) return '<div class="muted-empty">No data.</div>';
  const total = top.reduce((s, d) => s + Math.max(0, d.value), 0) || 1;

  const cx = 108;
  const cy = 108;
  const r = isDonut ? 72 : 44;
  const strokeW = isDonut ? 28 : 88;
  const circ = 2 * Math.PI * r;
  let offset = 0;

  const slices = top.map((d, i) => {
    const frac = Math.max(0, d.value) / total;
    const dash = frac * circ;
    const color = activePalette[i % activePalette.length];
    const pct = (frac * 100).toFixed(1);
    const valStr = formatMetric(d.value, isCurrency, isPercent);
    const el = `
      <circle class="chart-hover cross-filter-target" cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="${color}" stroke-width="${strokeW}"
        stroke-dasharray="${dash.toFixed(2)} ${(circ - dash).toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}"
        transform="rotate(-90 ${cx} ${cy})"
        data-cf-col="${esc(widget.axis)}" data-cf-val="${esc(d.label)}"
        data-tip="${esc(d.label)}: ${esc(valStr)} (${pct}%) — click to filter"/>`;
    offset += dash;
    return el;
  }).join('');

  const legend = top.map((d, i) => {
    const y = 26 + i * 26;
    const pct = ((Math.max(0, d.value) / total) * 100).toFixed(1);
    const shortLabel = d.label.length > 17 ? d.label.slice(0, 16) + '…' : d.label;
    return `
      <g transform="translate(226, ${y})">
        <rect width="10" height="10" rx="2" fill="${activePalette[i % activePalette.length]}"/>
        <text x="16" y="9" font-size="11.5" fill="currentColor" opacity="0.88">${esc(shortLabel)}</text>
        <text x="184" y="9" text-anchor="end" font-size="11" font-weight="600" fill="currentColor" opacity="0.72">${pct}%</text>
      </g>`;
  }).join('');

  const centerText = isDonut ? `
    <text x="${cx}" y="${cy - 2}" text-anchor="middle" font-size="14" font-weight="700" fill="currentColor">${esc(formatMetric(total, isCurrency, isPercent))}</text>
    <text x="${cx}" y="${cy + 14}" text-anchor="middle" font-size="10" fill="currentColor" opacity="0.6">Total</text>
  ` : '';

  return `<svg viewBox="0 0 430 216" role="img" aria-label="Pie chart">${slices}${centerText}${legend}</svg>`;
}

function renderScatterSvg(rows, widget) {
  const xCol = widget.axis;
  const yCol = widget.value;
  if (!xCol || !yCol || yCol === '__count__') {
    return '<div class="muted-empty">Select numeric columns for both Axis (X) and Values (Y).</div>';
  }

  const pts = [];
  const legendMap = new Map();
  for (const r of rows.slice(0, 250)) {
    const x = toNumber(r[xCol]);
    const y = toNumber(r[yCol]);
    if (x === null || y === null) continue;
    const leg = widget.legend ? String(r[widget.legend] ?? '(Blank)') : 'All';
    if (!legendMap.has(leg)) legendMap.set(leg, activePalette[legendMap.size % activePalette.length]);
    pts.push({ x, y, leg, color: legendMap.get(leg) });
  }
  if (!pts.length) return '<div class="muted-empty">No numeric pairs found for scatter plot.</div>';

  const W = 520;
  const H = 225;
  const padL = 56;
  const padR = 18;
  const padT = 16;
  const padB = 34;
  const plotW = W - padL - padR;
  const plotH = H - padT - padB;

  const minX = Math.min(...pts.map(p => p.x));
  const maxX = Math.max(...pts.map(p => p.x));
  const minY = Math.min(...pts.map(p => p.y));
  const maxY = Math.max(...pts.map(p => p.y));
  const spanX = maxX - minX || 1;
  const spanY = maxY - minY || 1;

  const circles = pts.map(p => {
    const cx = padL + ((p.x - minX) / spanX) * plotW;
    const cy = padT + plotH - ((p.y - minY) / spanY) * plotH;
    return `<circle class="chart-hover" cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4.5" fill="${p.color}" opacity="0.78"
      data-tip="${esc(p.leg)} · ${esc(xCol)}: ${formatCompact(p.x)}, ${esc(yCol)}: ${formatCompact(p.y)}"/>`;
  }).join('');

  return `
    <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Scatter chart">
      <line x1="${padL}" y1="${padT + plotH}" x2="${W - padR}" y2="${padT + plotH}" stroke="currentColor" opacity="0.2"/>
      <line x1="${padL}" y1="${padT}" x2="${padL}" y2="${padT + plotH}" stroke="currentColor" opacity="0.2"/>
      <text x="${padL}" y="${H - 10}" font-size="10" fill="currentColor" opacity="0.65">${formatCompact(minX)}</text>
      <text x="${W - padR}" y="${H - 10}" text-anchor="end" font-size="10" fill="currentColor" opacity="0.65">${formatCompact(maxX)}</text>
      <text x="${padL - 6}" y="${padT + 8}" text-anchor="end" font-size="10" fill="currentColor" opacity="0.65">${formatCompact(maxY)}</text>
      <text x="${padL - 6}" y="${padT + plotH}" text-anchor="end" font-size="10" fill="currentColor" opacity="0.65">${formatCompact(minY)}</text>
      ${circles}
    </svg>`;
}

function renderMatrixHtml(rows, widget, isCurrency, isPercent) {
  const rowField = widget.axis;
  if (!rowField) return '<div class="muted-empty">Assign an Axis (Rows) field.</div>';
  const colField = widget.legend;

  if (!colField) {
    const items = groupAndAggregate(rows, rowField, widget.value, widget.aggregation, widget.sortBy, widget.topN || 12, false);
    const total = items.reduce((s, x) => s + x.value, 0);
    return `
      <div class="mini-table-wrap">
        <table class="mini-table">
          <thead><tr><th>${esc(rowField)}</th><th class="num">${esc(widget.value === '__count__' ? 'Count' : widget.value)}</th></tr></thead>
          <tbody>
            ${items.map(it => `<tr><td>${esc(it.label)}</td><td class="num">${esc(formatMetric(it.value, isCurrency, isPercent))}</td></tr>`).join('')}
          </tbody>
          <tfoot><tr><th>Total</th><th class="num">${esc(formatMetric(total, isCurrency, isPercent))}</th></tr></tfoot>
        </table>
      </div>`;
  }

  const rowKeys = Array.from(new Set(rows.map(r => String(r[rowField] ?? '').trim() || '(Blank)'))).slice(0, 12);
  const colKeys = Array.from(new Set(rows.map(r => String(r[colField] ?? '').trim() || '(Blank)'))).slice(0, 8);

  const cellBuckets = new Map();
  for (const r of rows) {
    const rk = String(r[rowField] ?? '').trim() || '(Blank)';
    const ck = String(r[colField] ?? '').trim() || '(Blank)';
    const k = `${rk}\x1f${ck}`;
    if (!cellBuckets.has(k)) cellBuckets.set(k, []);
    cellBuckets.get(k).push(r);
  }

  const bodyRows = rowKeys.map(rk => {
    let rowSum = 0;
    const cells = colKeys.map(ck => {
      const grp = cellBuckets.get(`${rk}\x1f${ck}`) || [];
      const val = grp.length ? aggregateValues(grp, widget.value, widget.aggregation) : 0;
      rowSum += val;
      return `<td class="num">${grp.length ? esc(formatMetric(val, isCurrency, isPercent)) : '—'}</td>`;
    }).join('');
    return `<tr><td><strong>${esc(rk)}</strong></td>${cells}<td class="num"><strong>${esc(formatMetric(rowSum, isCurrency, isPercent))}</strong></td></tr>`;
  }).join('');

  return `
    <div class="mini-table-wrap">
      <table class="mini-table">
        <thead><tr><th>${esc(rowField)} \\ ${esc(colField)}</th>${colKeys.map(c => `<th class="num">${esc(c)}</th>`).join('')}<th class="num">Total</th></tr></thead>
        <tbody>${bodyRows}</tbody>
      </table>
    </div>`;
}

function renderTableHtml(rows, dataset, widget) {
  const cols = dataset.columns.slice(0, 7);
  const slice = rows.slice(0, 25);
  return `
    <div class="mini-table-wrap">
      <table class="mini-table">
        <thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr></thead>
        <tbody>
          ${slice.map(r => `<tr>${cols.map(c => {
            const p = dataset.profile?.columns[c];
            const isNum = p && isNumericType(p.type);
            return `<td class="${isNum ? 'num' : ''}">${esc(formatValue(r[c], p?.type || 'text'))}</td>`;
          }).join('')}</tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

function renderSlicerHtml(rows, widget, selectedValues = []) {
  const col = widget.axis;
  if (!col) return '<div class="muted-empty">Assign an Axis field to slice by.</div>';
  const counts = new Map();
  for (const r of rows) {
    const val = String(r[col] ?? '').trim() || '(Blank)';
    counts.set(val, (counts.get(val) || 0) + 1);
  }
  const items = Array.from(counts.entries())
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(0, 60);
  const selectedSet = new Set(selectedValues);

  return `
    <div class="slicer-wrap">
      <div class="slicer-pills">
        ${items.map(([val, cnt]) => {
          const active = selectedSet.has(val);
          return `<button type="button" class="slicer-pill ${active ? 'active' : ''}" data-slicer-wid="${esc(widget.id)}" data-slicer-col="${esc(col)}" data-slicer-val="${esc(val)}">
            <span>${esc(val)}</span>
            <small>${cnt}</small>
          </button>`;
        }).join('')}
      </div>
    </div>`;
}

// Backwards-compatible exports if needed
export function buildKpiCards() { return []; }
export function renderBarChartSvg() { return ''; }
export function renderLineChartSvg() { return ''; }
export function renderDonutChartSvg() { return ''; }
