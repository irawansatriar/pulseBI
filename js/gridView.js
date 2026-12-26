import { formatTypeShort, formatValue, isNullValue, isNumericType } from './parser.js';

const esc = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function renderGrid(dataset, prefix, model, options = {}) {
  const head = document.getElementById(`${prefix}GridHead`);
  const body = document.getElementById(`${prefix}GridBody`);
  head.innerHTML = `<tr><th scope="col">#</th>${dataset.columns.map((column, index) => {
    const profile = dataset.profile.columns[column];
    const selected = options.selectedColumn === column;
    const sorted = options.sortCol === column;
    const direction = sorted ? (options.sortDir === 'desc' ? 'descending' : 'ascending') : 'none';
    const title = `<span class="type-tag type-${profile.type}">${formatTypeShort(profile.type)}</span><span class="th-title">${esc(column)}</span>`;
    if (!options.onInspect) return `<th scope="col"><div class="th-inner">${title}</div></th>`;
    return `<th scope="col" class="${selected ? 'selected-col' : ''}" aria-sort="${direction}">
      <div class="th-inner">
        <div class="th-top">
          <button class="column-inspect" data-column-index="${index}" data-focus-key="inspect-${index}" title="Inspect ${esc(column)}">${title}</button>
          <button class="column-sort" data-sort-index="${index}" data-focus-key="sort-${index}" aria-label="Sort ${esc(column)} ${sorted && options.sortDir === 'asc' ? 'descending' : 'ascending'}">${sorted ? (options.sortDir === 'desc' ? '▼' : '▲') : '↕'}</button>
        </div>
        <div class="quality-bar" aria-hidden="true"><div class="q-valid" style="width:${100 - profile.nullPct}%"></div><div class="q-null" style="width:${profile.nullPct}%"></div></div>
        <div class="th-stats"><span>${profile.uniqueCount} distinct</span><span>${profile.nullCount ? `${profile.nullCount} null` : 'clean'}</span></div>
      </div>
    </th>`;
  }).join('')}</tr>`;

  body.innerHTML = model.rows.length ? model.rows.map((row, index) => `<tr data-row-id="${esc(row.id)}">
    <td class="row-num">${model.start + index + 1}</td>
    ${dataset.columns.map(column => {
      const profile = dataset.profile.columns[column];
      const value = row.original[column];
      const selected = options.selectedColumn === column ? 'selected-col' : '';
      if (isNullValue(value)) return `<td class="null-cell ${selected}">null</td>`;
      const display = formatValue(value, profile.type);
      return `<td class="${isNumericType(profile.type) ? 'num-cell' : ''} ${selected}" title="${esc(display)}">${esc(display)}</td>`;
    }).join('')}</tr>`).join('') : `<tr><td colspan="${dataset.columns.length + 1}" class="grid-empty">${options.query ? 'No rows match your search. Clear the search to see all rows.' : 'No rows to display. Review your query steps or import more data.'}</td></tr>`;

  head.querySelectorAll('[data-column-index]').forEach(button => button.addEventListener('click', () => options.onInspect(dataset.columns[Number(button.dataset.columnIndex)])));
  head.querySelectorAll('[data-sort-index]').forEach(button => button.addEventListener('click', () => options.onSort(dataset.columns[Number(button.dataset.sortIndex)])));
}
