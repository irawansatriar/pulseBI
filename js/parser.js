// Universal input auto-detector, parser, type inference, and column profiler.

const DELIMITERS = [',', '\t', ';', '|'];
const DELIMITER_NAMES = { ',': 'Comma', '\t': 'Tab', ';': 'Semicolon', '|': 'Pipe' };

const NULL_TOKENS = new Set(['', 'null', 'none', 'n/a', 'na', 'nan', '-', '--', 'undefined', '#n/a']);
const BOOL_TRUE = new Set(['true', 'yes', 'y', '1', 'on', 'active', 'paid']);
const BOOL_FALSE = new Set(['false', 'no', 'n', '0', 'off', 'inactive', 'unpaid']);

const CURRENCY_RE = /^\s*\(?[+\-]?\s*(?:[$€£¥₹]|RM|USD|EUR|GBP|MYR|SGD|AUD|CAD)\s*[\d,]+(?:\.\d+)?\)?\s*$/i;
const CURRENCY_TRAIL_RE = /^\s*\(?[+\-]?\s*[\d,]+(?:\.\d+)?\s*(?:[$€£¥₹]|RM|USD|EUR|GBP|MYR|SGD)\)?\s*$/i;
const PERCENT_RE = /^\s*[+\-]?\d+(?:,\d{3})*(?:\.\d+)?\s*%\s*$/;
const INT_RE = /^\s*\(?[+\-]?\d{1,3}(?:,\d{3})*\)?\s*$|^\s*[+\-]?\d+\s*$/;
const FLOAT_RE = /^\s*\(?[+\-]?\d{1,3}(?:,\d{3})*(?:\.\d+)\)?\s*$|^\s*[+\-]?\d+\.\d+\s*$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const URL_RE = /^https?:\/\/\S+$/i;
const ISO_DATE_RE = /^\d{4}-\d{1,2}-\d{1,2}$/;
const ISO_DATETIME_RE = /^\d{4}-\d{1,2}-\d{1,2}[T\s]\d{1,2}:\d{2}(?::\d{2})?/;
const SLASH_DATE_RE = /^\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}$/;
const MONTH_DATE_RE = /^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s,\-]+\d{1,2}(?:[\s,\-]+\d{2,4})?$|^\d{1,2}[\s\-]+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*[\s,\-]+\d{2,4}$/i;

export function isNullValue(val) {
  if (val === null || val === undefined) return true;
  if (typeof val === 'number') return Number.isNaN(val);
  if (typeof val === 'string') return NULL_TOKENS.has(val.trim().toLowerCase());
  return false;
}

export function toNumber(val) {
  if (typeof val === 'number') return Number.isFinite(val) ? val : null;
  if (isNullValue(val)) return null;
  let s = String(val).trim();
  const isNegParen = s.startsWith('(') && s.endsWith(')');
  if (isNegParen) s = s.slice(1, -1);
  s = s.replace(/(?:[$€£¥₹]|RM|USD|EUR|GBP|MYR|SGD|AUD|CAD|%|,|\s)/gi, '');
  if (s === '' || s === '-' || s === '+') return null;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return isNegParen ? -Math.abs(n) : n;
}

export function toDate(val) {
  if (val instanceof Date && !Number.isNaN(val.getTime())) return val;
  if (isNullValue(val)) return null;
  const s = String(val).trim();
  if (/^\d+$/.test(s)) return null;
  if (!(ISO_DATE_RE.test(s) || ISO_DATETIME_RE.test(s) || SLASH_DATE_RE.test(s) || MONTH_DATE_RE.test(s))) {
    return null;
  }
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return null;
  const year = d.getFullYear();
  if (year < 1900 || year > 2150) return null;
  return d;
}

export function detectDelimiter(text) {
  const sampleLines = text.split(/\r?\n/).filter(l => l.trim().length > 0).slice(0, 15);
  if (!sampleLines.length) return ',';

  let bestDelim = ',';
  let bestScore = -1;

  for (const delim of DELIMITERS) {
    const counts = sampleLines.map(line => countDelimiterOutsideQuotes(line, delim));
    const total = counts.reduce((a, b) => a + b, 0);
    if (total === 0) continue;
    const avg = total / counts.length;
    const nonZero = counts.filter(c => c > 0).length;
    const variance = counts.reduce((acc, c) => acc + Math.pow(c - avg, 2), 0) / counts.length;
    const consistency = 1 / (1 + variance);
    const score = (nonZero / counts.length) * consistency * Math.min(avg, 20);
    if (score > bestScore) {
      bestScore = score;
      bestDelim = delim;
    }
  }
  return bestDelim;
}

function countDelimiterOutsideQuotes(line, delim) {
  let count = 0;
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') i++;
      else inQuotes = !inQuotes;
    } else if (ch === delim && !inQuotes) {
      count++;
    }
  }
  return count;
}

export function parseDelimited(text, delimiter) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const len = text.length;

  for (let i = 0; i < len; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === delimiter) {
        row.push(cell);
        cell = '';
      } else if (ch === '\r') {
        if (text[i + 1] === '\n') i++;
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else if (ch === '\n') {
        row.push(cell);
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  // Drop trailing completely empty rows
  while (rows.length > 0 && rows[rows.length - 1].every(c => String(c).trim() === '')) {
    rows.pop();
  }
  return rows;
}

function flattenObject(obj, prefix = '', out = Object.create(null)) {
  for (const [key, val] of Object.entries(obj || {})) {
    const nextKey = prefix ? `${prefix}.${key}` : key;
    if (val !== null && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Date)) {
      flattenObject(val, nextKey, out);
    } else if (Array.isArray(val)) {
      out[nextKey] = val.map(v => (typeof v === 'object' ? JSON.stringify(v) : String(v))).join(', ');
    } else {
      out[nextKey] = val;
    }
  }
  return out;
}

function extractRecordArray(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    const preferred = ['data', 'rows', 'records', 'items', 'results', 'entries', 'values'];
    for (const key of preferred) {
      if (Array.isArray(parsed[key]) && parsed[key].length > 0 && typeof parsed[key][0] === 'object') {
        return parsed[key];
      }
    }
    let bestArr = null;
    for (const val of Object.values(parsed)) {
      if (Array.isArray(val) && val.length > 0 && (!bestArr || val.length > bestArr.length)) {
        if (typeof val[0] === 'object' && val[0] !== null) bestArr = val;
      }
    }
    if (bestArr) return bestArr;
    return [parsed];
  }
  throw new Error('JSON input does not contain tabular records.');
}

function recordsToMatrix(records) {
  const flat = records.map(r => (r && typeof r === 'object' && !Array.isArray(r) ? flattenObject(r) : { value: r }));
  const colSet = new Set();
  for (const rec of flat) {
    for (const k of Object.keys(rec)) colSet.add(k);
  }
  const columns = Array.from(colSet);
  const rows = flat.map(rec => columns.map(c => (rec[c] === undefined ? '' : rec[c])));
  return [columns, ...rows];
}

export function detectHeaderRow(matrix) {
  const maxScan = Math.min(matrix.length, 10);
  if (maxScan === 0) return 0;
  let bestIdx = 0;
  let bestScore = -Infinity;
  const maxCols = Math.max(...matrix.slice(0, maxScan).map(r => r.length), 1);

  for (let i = 0; i < maxScan; i++) {
    const row = matrix[i] || [];
    const nonEmpty = row.filter(c => String(c ?? '').trim() !== '');
    if (nonEmpty.length === 0) continue;
    const coverage = nonEmpty.length / maxCols;
    const textLike = nonEmpty.filter(c => {
      const s = String(c).trim();
      return Number.isNaN(Number(s.replace(/[$,%]/g, ''))) && !toDate(s);
    }).length / nonEmpty.length;
    const uniqueRatio = new Set(nonEmpty.map(c => String(c).trim().toLowerCase())).size / nonEmpty.length;
    const nextRow = matrix[i + 1];
    const nextHasNumbers = nextRow ? nextRow.some(c => toNumber(c) !== null) : false;

    const score = coverage * 3 + textLike * 2.5 + uniqueRatio * 2 + (nextHasNumbers ? 0.6 : 0) - i * 0.08;
    if (score > bestScore) {
      bestScore = score;
      bestIdx = i;
    }
  }
  return bestIdx;
}

export function matrixToTable(matrix, headerRowIdx = null) {
  if (!matrix || matrix.length === 0) {
    return { columns: [], rows: [], headerRowIdx: 0 };
  }
  const hIdx = headerRowIdx !== null ? Math.max(0, Math.min(headerRowIdx, matrix.length - 1)) : detectHeaderRow(matrix);
  const rawHeaders = matrix[hIdx] || [];
  const dataRows = matrix.slice(hIdx + 1);
  const colCount = Math.max(
    rawHeaders.length,
    ...dataRows.slice(0, 200).map(r => r.length),
    0
  );

  // Deduplicate & fill blank headers
  const used = new Set();
  const columns = [];
  for (let i = 0; i < colCount; i++) {
    let name = String(rawHeaders[i] ?? '').trim() || `Column ${i + 1}`;
    const original = name;
    let suffix = 2;
    while (used.has(name.toLowerCase())) name = `${original} (${suffix++})`;
    used.add(name.toLowerCase());
    columns.push(name);
  }

  const rows = dataRows
    .filter(r => r.some(c => String(c ?? '').trim() !== ''))
    .map(r => {
      const obj = Object.create(null);
      for (let i = 0; i < columns.length; i++) {
        obj[columns[i]] = r[i] !== undefined ? r[i] : '';
      }
      return obj;
    });

  return { columns, rows, headerRowIdx: hIdx };
}

export function inferColumnType(values, colName = '') {
  const nonNull = values.filter(v => !isNullValue(v));
  const total = nonNull.length;
  if (total === 0) return { type: 'text', confidence: 0 };

  const sample = nonNull.length > 500 ? nonNull.slice(0, 500) : nonNull;
  const n = sample.length;
  const counts = {
    currency: 0,
    percentage: 0,
    integer: 0,
    float: 0,
    date: 0,
    datetime: 0,
    boolean: 0,
    email: 0,
    url: 0,
  };

  for (const raw of sample) {
    if (raw instanceof Date) { counts.datetime++; continue; }
    if (typeof raw === 'boolean') { counts.boolean++; continue; }
    if (typeof raw === 'number') {
      if (Number.isInteger(raw)) counts.integer++;
      else counts.float++;
      continue;
    }
    const s = String(raw).trim();
    const low = s.toLowerCase();
    if (BOOL_TRUE.has(low) || BOOL_FALSE.has(low)) counts.boolean++;
    if (CURRENCY_RE.test(s) || CURRENCY_TRAIL_RE.test(s)) { counts.currency++; continue; }
    if (PERCENT_RE.test(s)) { counts.percentage++; continue; }
    if (FLOAT_RE.test(s)) { counts.float++; continue; }
    if (INT_RE.test(s)) { counts.integer++; continue; }
    if (ISO_DATETIME_RE.test(s)) { counts.datetime++; continue; }
    if (toDate(s)) { counts.date++; continue; }
    if (EMAIL_RE.test(s)) { counts.email++; continue; }
    if (URL_RE.test(s)) { counts.url++; continue; }
  }

  const threshold = 0.85;
  const ratio = k => counts[k] / n;

  // Prefer numeric over boolean for pure 0/1 unless name hints boolean
  const lowerName = colName.toLowerCase();
  const numericRatio = (counts.integer + counts.float) / n;

  if (ratio('currency') >= threshold) return { type: 'currency', confidence: ratio('currency') };
  if (ratio('percentage') >= threshold) return { type: 'percentage', confidence: ratio('percentage') };
  if (ratio('datetime') >= threshold) return { type: 'datetime', confidence: ratio('datetime') };
  if (ratio('date') + ratio('datetime') >= threshold) return { type: 'date', confidence: ratio('date') + ratio('datetime') };
  if (ratio('email') >= threshold) return { type: 'email', confidence: ratio('email') };
  if (ratio('url') >= threshold) return { type: 'url', confidence: ratio('url') };

  if (ratio('boolean') >= threshold && (numericRatio < threshold || /^(is|has|active|paid|flag|enabled)/.test(lowerName))) {
    return { type: 'boolean', confidence: ratio('boolean') };
  }
  if (counts.integer / n >= threshold) {
    return { type: 'integer', confidence: counts.integer / n };
  }
  if (numericRatio >= threshold) {
    return { type: 'float', confidence: numericRatio };
  }

  const uniqueCount = new Set(nonNull.map(v => String(v).trim())).size;
  const uniqueRatio = uniqueCount / total;
  if (/(id$|_id$|\bid\b|code|sku|uuid)/i.test(colName) && uniqueRatio >= 0.85) {
    return { type: 'id', confidence: 0.9 };
  }
  if (uniqueCount <= Math.min(25, Math.max(2, total * 0.4))) {
    return { type: 'category', confidence: 0.9 };
  }
  return { type: 'text', confidence: 0.8 };
}

export function isNumericType(type) {
  return ['integer', 'float', 'currency', 'percentage'].includes(type);
}

export function isDateType(type) {
  return ['date', 'datetime'].includes(type);
}

export function profileDataset(columns, rows, typeOverrides = {}) {
  const rowCount = rows.length;
  const profiles = Object.create(null);
  let totalValid = 0;
  let totalCells = rowCount * columns.length;

  for (const col of columns) {
    const values = rows.map(r => r[col]);
    const inferred = inferColumnType(values, col);
    const type = typeOverrides[col] || inferred.type;

    let nullCount = 0;
    const freq = new Map();
    const numericVals = [];
    const dateVals = [];

    for (const v of values) {
      if (isNullValue(v)) {
        nullCount++;
        continue;
      }
      const key = String(v).trim();
      freq.set(key, (freq.get(key) || 0) + 1);
      if (isNumericType(type)) {
        const n = toNumber(v);
        if (n !== null) numericVals.push(n);
      } else if (isDateType(type)) {
        const d = toDate(v);
        if (d !== null) dateVals.push(d);
      }
    }

    const validCount = rowCount - nullCount;
    totalValid += validCount;
    const uniqueCount = freq.size;

    const topValues = Array.from(freq.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([value, count]) => ({ value, count, pct: validCount ? (count / validCount) * 100 : 0 }));

    let stats = null;
    if (isNumericType(type) && numericVals.length > 0) {
      const sorted = [...numericVals].sort((a, b) => a - b);
      const sum = numericVals.reduce((a, b) => a + b, 0);
      const mid = Math.floor(sorted.length / 2);
      const median = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
      stats = {
        min: sorted[0],
        max: sorted[sorted.length - 1],
        sum,
        mean: sum / numericVals.length,
        median,
      };
    } else if (isDateType(type) && dateVals.length > 0) {
      const times = dateVals.map(d => d.getTime()).sort((a, b) => a - b);
      stats = {
        minDate: new Date(times[0]),
        maxDate: new Date(times[times.length - 1]),
      };
    }

    profiles[col] = {
      name: col,
      type,
      inferredType: inferred.type,
      isOverridden: Boolean(typeOverrides[col]),
      confidence: inferred.confidence,
      count: rowCount,
      validCount,
      nullCount,
      nullPct: rowCount ? (nullCount / rowCount) * 100 : 0,
      uniqueCount,
      uniquePct: validCount ? (uniqueCount / validCount) * 100 : 0,
      topValues,
      stats,
    };
  }

  // Count duplicate rows
  const seen = new Set();
  let duplicateRows = 0;
  for (const r of rows) {
    const sig = columns.map(c => String(r[c] ?? '')).join('\x1f');
    if (seen.has(sig)) duplicateRows++;
    else seen.add(sig);
  }

  const qualityScore = totalCells > 0 ? Math.round((totalValid / totalCells) * 100) : 100;
  const recommendations = recommendVisuals(columns, profiles);

  return {
    columns: profiles,
    rowCount,
    columnCount: columns.length,
    duplicateRows,
    qualityScore,
    recommendations,
  };
}

export function recommendVisuals(columns, profiles) {
  const recs = [];
  const nums = columns.filter(c => isNumericType(profiles[c].type) && !/^id$/i.test(c));
  const dates = columns.filter(c => isDateType(profiles[c].type));
  const cats = columns.filter(c => profiles[c].type === 'category' || (profiles[c].type === 'text' && profiles[c].uniqueCount >= 2 && profiles[c].uniqueCount <= 18));

  const primaryMeasure = nums.find(c => /revenue|sales|amount|profit|total|salary|sessions|value/i.test(c)) || nums[0];

  if (dates.length > 0 && primaryMeasure) {
    recs.push({
      id: 'trend-line',
      kind: 'line',
      title: `${primaryMeasure} over ${dates[0]}`,
      dimension: dates[0],
      measure: primaryMeasure,
      reason: 'Date + numeric measure detected',
    });
  }

  if (cats.length > 0 && primaryMeasure) {
    recs.push({
      id: 'bar-cat-1',
      kind: 'bar',
      title: `${primaryMeasure} by ${cats[0]}`,
      dimension: cats[0],
      measure: primaryMeasure,
      reason: 'Category + measure breakdown',
    });
  }

  if (cats.length > 1 && primaryMeasure) {
    const donutCat = cats.find(c => profiles[c].uniqueCount <= 8 && c !== cats[0]) || cats[1];
    recs.push({
      id: 'donut-cat',
      kind: 'donut',
      title: `Share of ${primaryMeasure} by ${donutCat}`,
      dimension: donutCat,
      measure: primaryMeasure,
      reason: 'Low-cardinality share breakdown',
    });
  } else if (cats.length > 0) {
    recs.push({
      id: 'bar-count',
      kind: 'bar',
      title: `Record count by ${cats[0]}`,
      dimension: cats[0],
      measure: '__count__',
      reason: 'Category distribution',
    });
  }

  const secondaryMeasure = nums.find(c => c !== primaryMeasure && /profit|cost|margin|conversions|units|count/i.test(c))
    || nums.find(c => c !== primaryMeasure);
  if (secondaryMeasure && cats.length > 0) {
    recs.push({
      id: 'bar-measure-2',
      kind: 'bar',
      title: `${secondaryMeasure} by ${cats[0]}`,
      dimension: cats[0],
      measure: secondaryMeasure,
      reason: 'Secondary metric comparison',
    });
  }

  return recs.slice(0, 4);
}

export function parseTextInput(rawText, name = 'Dataset', fileExt = '') {
  const text = String(rawText || '').replace(/^\uFEFF/, '').trim();
  if (!text) throw new Error('Input is empty.');

  const ext = fileExt.toLowerCase();
  const looksJson = ext === 'json' || text.startsWith('{') || text.startsWith('[');

  if (looksJson) {
    try {
      const parsed = JSON.parse(text);
      const records = extractRecordArray(parsed);
      const matrix = recordsToMatrix(records);
      const table = matrixToTable(matrix, 0);
      return {
        name,
        format: 'JSON',
        detail: Array.isArray(parsed) ? 'Array of objects' : 'Nested JSON extracted',
        matrix,
        ...table,
      };
    } catch (err) {
      // Check NDJSON / JSONL
      const lines = text.split(/\r?\n/).filter(l => l.trim().length > 0);
      if (lines.length >= 2 && lines.every(l => l.trim().startsWith('{'))) {
        const records = lines.map(l => JSON.parse(l));
        const matrix = recordsToMatrix(records);
        const table = matrixToTable(matrix, 0);
        return {
          name,
          format: 'NDJSON',
          detail: `${lines.length} JSON lines`,
          matrix,
          ...table,
        };
      }
      if (ext === 'json') throw new Error(`Invalid JSON: ${err.message}`);
    }
  }

  const delimiter = ext === 'tsv' ? '\t' : detectDelimiter(text);
  const matrix = parseDelimited(text, delimiter);
  if (matrix.length < 1) throw new Error('Could not detect any rows.');
  const table = matrixToTable(matrix);

  return {
    name,
    format: delimiter === '\t' ? 'TSV' : delimiter === ',' ? 'CSV' : 'Delimited',
    detail: `${DELIMITER_NAMES[delimiter] || delimiter} delimiter`,
    delimiter,
    matrix,
    ...table,
  };
}

export async function parseExcelFile(file) {
  const XLSX = await import('xlsx');
  if (/\.xls$/i.test(file.name)) {
    XLSX.set_cptable(await import('xlsx/dist/cpexcel.full.mjs'));
  }
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array', cellDates: true });
  const baseName = file.name.replace(/\.[^.]+$/, '');
  const sheets = workbook.SheetNames.map(sheetName => {
    const ws = workbook.Sheets[sheetName];
    const matrix = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '', raw: false });
    return {
      sheetName,
      name: workbook.SheetNames.length > 1 ? `${baseName} — ${sheetName}` : baseName,
      rowCount: Math.max(0, matrix.length - 1),
      colCount: matrix[0] ? matrix[0].length : 0,
      matrix,
    };
  });
  const nonEmptySheets = sheets.filter(sheet => sheet.matrix.some(row => row.some(cell => String(cell ?? '').trim())));
  if (!nonEmptySheets.length) throw new Error('This workbook has no non-empty worksheets.');
  return nonEmptySheets;
}

export function formatTypeShort(type) {
  const map = {
    integer: '123',
    float: '1.2',
    currency: '$',
    percentage: '%',
    date: 'DATE',
    datetime: 'DT',
    boolean: 'T/F',
    email: '@',
    url: 'URL',
    id: 'ID',
    category: 'CAT',
    text: 'ABC',
  };
  return map[type] || 'ABC';
}

export function formatValue(val, type) {
  if (val === null || val === undefined || val === '') return '';
  if (typeof val === 'number') {
    if (type === 'currency') return '$' + val.toLocaleString(undefined, { maximumFractionDigits: 2 });
    if (type === 'percentage') return val.toFixed(1) + '%';
    if (type === 'integer') return Math.round(val).toLocaleString();
    return val.toLocaleString(undefined, { maximumFractionDigits: 2 });
  }
  return String(val);
}

export function formatCompact(num) {
  if (!Number.isFinite(num)) return '—';
  const abs = Math.abs(num);
  if (abs >= 1_000_000) return (num / 1_000_000).toFixed(2) + 'M';
  if (abs >= 10_000) return (num / 1_000).toFixed(1) + 'K';
  if (abs >= 1_000) return Math.round(num).toLocaleString();
  if (Number.isInteger(num)) return String(num);
  return num.toFixed(2);
}
