import {
  createTable,
  getCoreRowModel,
  getFilteredRowModel,
  getSortedRowModel,
  getPaginationRowModel,
} from '@tanstack/table-core';
import { isDateType, isNullValue, isNumericType, toDate, toNumber } from './parser.js';

// The full dataset is filtered and sorted before a page is selected.
export function createGridModel(dataset, options = {}) {
  const pageSize = [25, 50, 100].includes(Number(options.pageSize)) ? Number(options.pageSize) : 50;
  const sortIndex = dataset.columns.indexOf(options.sortCol);
  const columns = dataset.columns.map((name, index) => ({
    id: `col_${index}`,
    accessorFn: row => {
      const value = row[name];
      if (isNullValue(value)) return undefined;
      const type = dataset.profile.columns[name]?.type;
      if (isNumericType(type)) return toNumber(value) ?? undefined;
      if (isDateType(type)) return toDate(value)?.getTime();
      return String(value);
    },
    meta: { name },
    sortingFn: 'basic',
    sortUndefined: 'last',
  }));
  const table = createTable({
    data: dataset.rows,
    columns,
    getRowId: (_row, index) => `${dataset.id}:${index}`,
    state: {
      globalFilter: String(options.query || '').trim().toLowerCase(),
      columnFilters: [],
      sorting: sortIndex < 0 ? [] : [{ id: `col_${sortIndex}`, desc: options.sortDir === 'desc' }],
      pagination: { pageIndex: Math.max(0, (Number(options.page) || 1) - 1), pageSize },
      columnPinning: { left: [], right: [] },
    },
    onStateChange: () => {},
    renderFallbackValue: '',
    getColumnCanGlobalFilter: () => true,
    globalFilterFn: (row, columnId, query) => {
      const name = columns.find(column => column.id === columnId).meta.name;
      return String(row.original[name] ?? '').toLowerCase().includes(query);
    },
    getCoreRowModel: getCoreRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    autoResetPageIndex: false,
  });
  const count = table.getFilteredRowModel().rows.length;
  const pageCount = Math.max(1, Math.ceil(count / pageSize));
  const page = Math.max(1, Math.min(pageCount, Number(options.page) || 1));
  table.setOptions(previous => ({
    ...previous,
    state: { ...previous.state, pagination: { pageIndex: page - 1, pageSize } },
  }));
  return { table, rows: table.getRowModel().rows, count, page, pageSize, pageCount, start: (page - 1) * pageSize };
}
