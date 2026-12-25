// Power Query-style reversible transform engine with a safe formula parser (no eval).

import { isNullValue, toDate, toNumber } from './parser.js';

// ---------- Safe Formula Parser & Evaluator ----------

function tokenizeFormula(expr) {
  const tokens = [];
  let i = 0;
  const s = String(expr || '');

  while (i < s.length) {
    const ch = s[i];
    if (/\s/.test(ch)) { i++; continue; }

    // Column reference: [Column Name]
    if (ch === '[') {
      const end = s.indexOf(']', i + 1);
      if (end === -1) throw new Error('Unclosed column reference "["');
      tokens.push({ type: 'col', value: s.slice(i + 1, end).trim() });
      i = end + 1;
      continue;
    }

    // String literal: "..." or '...'
    if (ch === '"' || ch === "'") {
      const quote = ch;
      let str = '';
      i++;
      while (i < s.length && s[i] !== quote) {
        if (s[i] === '\\' && i + 1 < s.length) { str += s[i + 1]; i += 2; }
        else { str += s[i++]; }
      }
      if (s[i] !== quote) throw new Error('Unclosed string literal');
      i++;
      tokens.push({ type: 'str', value: str });
      continue;
    }

    // Number literal
    if (/\d/.test(ch) || (ch === '.' && /\d/.test(s[i + 1] || ''))) {
      let num = '';
      while (i < s.length && /[\d.]/.test(s[i])) num += s[i++];
      const n = Number(num);
      if (!Number.isFinite(n)) throw new Error(`Invalid number "${num}"`);
      tokens.push({ type: 'num', value: n });
      continue;
    }

    // Two-character operators
    const two = s.slice(i, i + 2);
    if (['!=', '<>', '<=', '>=', '==', '&&', '||'].includes(two)) {
      tokens.push({ type: 'op', value: two === '<>' ? '!=' : two === '==' ? '=' : two });
      i += 2;
      continue;
    }

    // Single-character operators & punctuation
    if ('+-*/%()=,<>!'.includes(ch)) {
      tokens.push({ type: ch === '(' || ch === ')' || ch === ',' ? ch : 'op', value: ch });
      i++;
      continue;
    }

    // Identifier (function name or boolean)
    if (/[a-zA-Z_]/.test(ch)) {
      let id = '';
      while (i < s.length && /[a-zA-Z0-9_]/.test(s[i])) id += s[i++];
      const up = id.toUpperCase();
      if (up === 'TRUE') tokens.push({ type: 'bool', value: true });
      else if (up === 'FALSE') tokens.push({ type: 'bool', value: false });
      else if (up === 'NULL') tokens.push({ type: 'null', value: null });
      else if (up === 'AND') tokens.push({ type: 'op', value: '&&' });
      else if (up === 'OR') tokens.push({ type: 'op', value: '||' });
      else tokens.push({ type: 'id', value: up });
      continue;
    }

    throw new Error(`Unexpected character "${ch}" in formula`);
  }

  return tokens;
}

const FORMULA_FUNCS = {
  ROUND: (x, d = 0) => {
    const n = toNumber(x);
    if (n === null) return '';
    const f = Math.pow(10, Number(d) || 0);
    return Math.round(n * f) / f;
  },
  ABS: x => {
    const n = toNumber(x);
    return n === null ? '' : Math.abs(n);
  },
  MIN: (...args) => {
    const nums = args.map(toNumber).filter(n => n !== null);
    return nums.length ? Math.min(...nums) : '';
  },
  MAX: (...args) => {
    const nums = args.map(toNumber).filter(n => n !== null);
    return nums.length ? Math.max(...nums) : '';
  },
  IF: (cond, a, b) => (truthy(cond) ? a : b),
  UPPER: x => String(x ?? '').toUpperCase(),
  LOWER: x => String(x ?? '').toLowerCase(),
  TRIM: x => String(x ?? '').trim(),
  LEN: x => String(x ?? '').length,
  CONCAT: (...args) => args.map(a => (a === null || a === undefined ? '' : String(a))).join(''),
  COALESCE: (...args) => {
    for (const a of args) {
      if (a === null || a === undefined) continue;
      if (typeof a === 'number' && Number.isNaN(a)) continue;
      if (String(a).trim() === '') continue;
      return a;
    }
    return '';
  },
  NUM: x => {
    const n = toNumber(x);
    return n === null ? '' : n;
  },
};

function truthy(v) {
  if (typeof v === 'boolean') return v;
  if (typeof v === 'number') return v !== 0 && !Number.isNaN(v);
  if (v === null || v === undefined) return false;
  const s = String(v).trim().toLowerCase();
  return s !== '' && s !== 'false' && s !== '0' && s !== 'null';
}

function asNum(v) {
  const n = toNumber(v);
  return n === null ? NaN : n;
}

function compareValues(a, b) {
  const na = toNumber(a);
  const nb = toNumber(b);
  if (na !== null && nb !== null) return na - nb;
  const da = toDate(a);
  const db = toDate(b);
  if (da && db) return da.getTime() - db.getTime();
  return String(a ?? '').localeCompare(String(b ?? ''), undefined, { sensitivity: 'base' });
}

export function compileFormula(expr) {
  const tokens = tokenizeFormula(expr);
  if (!tokens.length) throw new Error('Formula is empty.');

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseOr() {
    let left = parseAnd();
    while (peek()?.type === 'op' && peek().value === '||') {
      consume();
      const right = parseAnd();
      const l = left, r = right;
      left = row => truthy(l(row)) || truthy(r(row));
    }
    return left;
  }

  function parseAnd() {
    let left = parseCompare();
    while (peek()?.type === 'op' && peek().value === '&&') {
      consume();
      const right = parseCompare();
      const l = left, r = right;
      left = row => truthy(l(row)) && truthy(r(row));
    }
    return left;
  }

  function parseCompare() {
    let left = parseAdd();
    while (peek()?.type === 'op' && ['=', '!=', '<', '<=', '>', '>='].includes(peek().value)) {
      const op = consume().value;
      const right = parseAdd();
      const l = left, r = right;
      left = row => {
        const av = l(row);
        const bv = r(row);
        const cmp = compareValues(av, bv);
        if (op === '=') return String(av ?? '').toLowerCase() === String(bv ?? '').toLowerCase() || (toNumber(av) !== null && toNumber(bv) !== null && cmp === 0);
        if (op === '!=') return !(String(av ?? '').toLowerCase() === String(bv ?? '').toLowerCase() || (toNumber(av) !== null && toNumber(bv) !== null && cmp === 0));
        if (op === '<') return cmp < 0;
        if (op === '<=') return cmp <= 0;
        if (op === '>') return cmp > 0;
        if (op === '>=') return cmp >= 0;
        return false;
      };
    }
    return left;
  }

  function parseAdd() {
    let left = parseMul();
    while (peek()?.type === 'op' && ['+', '-'].includes(peek().value)) {
      const op = consume().value;
      const right = parseMul();
      const l = left, r = right;
      left = row => {
        const av = l(row);
        const bv = r(row);
        if (op === '+') {
          const na = toNumber(av);
          const nb = toNumber(bv);
          if (na !== null && nb !== null) return na + nb;
          return `${av ?? ''}${bv ?? ''}`;
        }
        const na = asNum(av);
        const nb = asNum(bv);
        return Number.isNaN(na) || Number.isNaN(nb) ? '' : na - nb;
      };
    }
    return left;
  }

  function parseMul() {
    let left = parseUnary();
    while (peek()?.type === 'op' && ['*', '/', '%'].includes(peek().value)) {
      const op = consume().value;
      const right = parseUnary();
      const l = left, r = right;
      left = row => {
        const na = asNum(l(row));
        const nb = asNum(r(row));
        if (Number.isNaN(na) || Number.isNaN(nb)) return '';
        if (op === '*') return na * nb;
        if (op === '/') return nb === 0 ? '' : na / nb;
        return nb === 0 ? '' : na % nb;
      };
    }
    return left;
  }

  function parseUnary() {
    if (peek()?.type === 'op' && peek().value === '-') {
      consume();
      const inner = parseUnary();
      return row => {
        const n = asNum(inner(row));
        return Number.isNaN(n) ? '' : -n;
      };
    }
    if (peek()?.type === 'op' && peek().value === '!') {
      consume();
      const inner = parseUnary();
      return row => !truthy(inner(row));
    }
    return parsePrimary();
  }

  function parsePrimary() {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of formula.');
    if (tok.type === 'num' || tok.type === 'str' || tok.type === 'bool' || tok.type === 'null') {
      consume();
      return () => tok.value;
    }
    if (tok.type === 'col') {
      consume();
      const name = tok.value;
      return row => (Object.prototype.hasOwnProperty.call(row, name) ? row[name] : '');
    }
    if (tok.type === '(') {
      consume();
      const inner = parseOr();
      if (peek()?.type !== ')') throw new Error('Missing closing ")"');
      consume();
      return inner;
    }
    if (tok.type === 'id') {
      const fnName = consume().value;
      const fn = FORMULA_FUNCS[fnName];
      if (!fn) throw new Error(`Unknown function "${fnName}"`);
      if (peek()?.type !== '(') throw new Error(`Expected "(" after ${fnName}`);
      consume();
      const args = [];
      if (peek()?.type !== ')') {
        args.push(parseOr());
        while (peek()?.type === ',') {
          consume();
          args.push(parseOr());
        }
      }
      if (peek()?.type !== ')') throw new Error(`Missing closing ")" for ${fnName}`);
      consume();
      return row => fn(...args.map(a => a(row)));
    }
    throw new Error(`Unexpected token "${tok.value}"`);
  }

  const evalFn = parseOr();
  if (pos < tokens.length) throw new Error(`Unexpected trailing token "${tokens[pos].value}"`);
  return evalFn;
}

// ---------- Filter Matching ----------

function matchesFilter(cellVal, op, v1, v2) {
  if (op === 'is_null') return isNullValue(cellVal);
  if (op === 'not_null') return !isNullValue(cellVal);

  const s = String(cellVal ?? '').trim().toLowerCase();
  const q1 = String(v1 ?? '').trim().toLowerCase();

  if (op === 'contains') return s.includes(q1);
  if (op === 'not_contains') return !s.includes(q1);
  if (op === 'starts_with') return s.startsWith(q1);
  if (op === 'ends_with') return s.endsWith(q1);

  if (op === 'equals') {
    const na = toNumber(cellVal);
    const nb = toNumber(v1);
    if (na !== null && nb !== null) return na === nb;
    return s === q1;
  }
  if (op === 'not_equals') {
    const na = toNumber(cellVal);
    const nb = toNumber(v1);
    if (na !== null && nb !== null) return na !== nb;
    return s !== q1;
  }

  if (op === 'gt' || op === 'gte' || op === 'lt' || op === 'lte' || op === 'between') {
    if (isNullValue(cellVal)) return false;
    const cmp1 = compareValues(cellVal, v1);
    if (op === 'gt') return cmp1 > 0;
    if (op === 'gte') return cmp1 >= 0;
    if (op === 'lt') return cmp1 < 0;
    if (op === 'lte') return cmp1 <= 0;
    if (op === 'between') {
      const cmp2 = compareValues(cellVal, v2);
      return cmp1 >= 0 && cmp2 <= 0;
    }
  }
  return true;
}

// ---------- Aggregation Helpers ----------

function computeAgg(values, agg) {
  if (agg === 'count') return values.length;
  if (agg === 'countDistinct') {
    return new Set(values.filter(v => !isNullValue(v)).map(v => String(v).trim())).size;
  }
  const nums = values.map(toNumber).filter(n => n !== null);
  if (!nums.length) return '';
  if (agg === 'sum') return Math.round(nums.reduce((a, b) => a + b, 0) * 100) / 100;
  if (agg === 'avg') return Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
  if (agg === 'min') return Math.min(...nums);
  if (agg === 'max') return Math.max(...nums);
  return '';
}

function toTitleCase(str) {
  return String(str ?? '').replace(/\w\S*/g, w => w[0].toUpperCase() + w.slice(1).toLowerCase());
}

// ---------- Execute Full Step Pipeline ----------

export function executeTransformSteps(baseColumns, baseRows, steps, allDatasets = [], selfId = null) {
  let columns = [...baseColumns];
  let rows = baseRows.map(r => ({ ...r }));
  const stepMeta = {}; // stepId -> { rowCount, colCount, error? }

  for (const step of steps) {
    if (step.enabled === false) {
      stepMeta[step.id] = { rowCount: rows.length, colCount: columns.length, disabled: true };
      continue;
    }

    try {
      switch (step.type) {
        case 'trim': {
          const targetCols = step.column ? [step.column] : columns;
          rows = rows.map(r => {
            const copy = { ...r };
            for (const c of targetCols) {
              if (typeof copy[c] === 'string') copy[c] = copy[c].trim();
            }
            return copy;
          });
          break;
        }

        case 'dedup': {
          const keyCols = step.columns?.length ? step.columns.filter(c => columns.includes(c)) : columns;
          const seen = new Set();
          rows = rows.filter(r => {
            const sig = keyCols.map(c => String(r[c] ?? '')).join('\x1f');
            if (seen.has(sig)) return false;
            seen.add(sig);
            return true;
          });
          break;
        }

        case 'dropEmpty': {
          const checkCols = step.column ? [step.column] : columns;
          rows = rows.filter(r => checkCols.every(c => !isNullValue(r[c])));
          break;
        }

        case 'rename': {
          if (step.from && step.to && step.from !== step.to && columns.includes(step.from) && !columns.includes(step.to)) {
            columns = columns.map(c => (c === step.from ? step.to : c));
            rows = rows.map(r => {
              const copy = {};
              for (const [k, v] of Object.entries(r)) {
                copy[k === step.from ? step.to : k] = v;
              }
              return copy;
            });
          }
          break;
        }

        case 'removeColumn': {
          const dropSet = new Set(step.columns || (step.column ? [step.column] : []));
          columns = columns.filter(c => !dropSet.has(c));
          rows = rows.map(r => {
            const copy = { ...r };
            for (const d of dropSet) delete copy[d];
            return copy;
          });
          break;
        }

        case 'filter': {
          if (!columns.includes(step.column)) throw new Error(`Column "${step.column}" not found.`);
          rows = rows.filter(r => matchesFilter(r[step.column], step.operator, step.value, step.value2));
          break;
        }

        case 'sort': {
          if (!columns.includes(step.column)) throw new Error(`Column "${step.column}" not found.`);
          const dir = step.direction === 'desc' ? -1 : 1;
          rows = [...rows].sort((a, b) => compareValues(a[step.column], b[step.column]) * dir);
          break;
        }

        case 'replace': {
          if (!columns.includes(step.column)) throw new Error(`Column "${step.column}" not found.`);
          const col = step.column;
          const find = String(step.find ?? '');
          const rep = step.replaceWith ?? '';
          rows = rows.map(r => {
            const copy = { ...r };
            const cur = copy[col];
            if (step.mode === 'exact') {
              if (String(cur ?? '') === find) copy[col] = rep;
            } else {
              copy[col] = String(cur ?? '').split(find).join(rep);
            }
            return copy;
          });
          break;
        }

        case 'fillNull': {
          if (!columns.includes(step.column)) throw new Error(`Column "${step.column}" not found.`);
          const col = step.column;
          let fillVal = step.value ?? '';

          if (step.strategy === 'zero') fillVal = 0;
          else if (step.strategy === 'mean' || step.strategy === 'median') {
            const nums = rows.map(r => toNumber(r[col])).filter(n => n !== null).sort((a, b) => a - b);
            if (nums.length) {
              if (step.strategy === 'mean') {
                fillVal = Math.round((nums.reduce((a, b) => a + b, 0) / nums.length) * 100) / 100;
              } else {
                const mid = Math.floor(nums.length / 2);
                fillVal = nums.length % 2 === 0 ? (nums[mid - 1] + nums[mid]) / 2 : nums[mid];
              }
            }
          }

          if (step.strategy === 'forward') {
            let last = '';
            rows = rows.map(r => {
              const copy = { ...r };
              if (isNullValue(copy[col])) copy[col] = last;
              else last = copy[col];
              return copy;
            });
          } else if (step.strategy === 'backward') {
            const out = rows.map(r => ({ ...r }));
            let nextVal = '';
            for (let i = out.length - 1; i >= 0; i--) {
              if (isNullValue(out[i][col])) out[i][col] = nextVal;
              else nextVal = out[i][col];
            }
            rows = out;
          } else {
            rows = rows.map(r => {
              const copy = { ...r };
              if (isNullValue(copy[col])) copy[col] = fillVal;
              return copy;
            });
          }
          break;
        }

        case 'case': {
          if (!columns.includes(step.column)) throw new Error(`Column "${step.column}" not found.`);
          const col = step.column;
          rows = rows.map(r => {
            const copy = { ...r };
            if (!isNullValue(copy[col])) {
              const s = String(copy[col]);
              if (step.mode === 'upper') copy[col] = s.toUpperCase();
              else if (step.mode === 'lower') copy[col] = s.toLowerCase();
              else if (step.mode === 'title') copy[col] = toTitleCase(s);
            }
            return copy;
          });
          break;
        }

        case 'split': {
          if (!columns.includes(step.column)) throw new Error(`Column "${step.column}" not found.`);
          const col = step.column;
          const delim = step.delimiter === '\\t' ? '\t' : (step.delimiter || ' ');
          const partsCount = Math.max(2, Math.min(8, Number(step.parts) || 2));
          const newNames = [];
          for (let i = 1; i <= partsCount; i++) {
            newNames.push(step.newNames?.[i - 1]?.trim() || `${col}_${i}`);
          }
          const idx = columns.indexOf(col);
          const nextCols = [...columns];
          if (step.dropOriginal) nextCols.splice(idx, 1, ...newNames);
          else nextCols.splice(idx + 1, 0, ...newNames);
          columns = Array.from(new Set(nextCols));

          rows = rows.map(r => {
            const copy = { ...r };
            const pieces = String(copy[col] ?? '').split(delim);
            for (let i = 0; i < partsCount; i++) {
              if (i === partsCount - 1 && pieces.length > partsCount) {
                copy[newNames[i]] = pieces.slice(i).join(delim).trim();
              } else {
                copy[newNames[i]] = (pieces[i] ?? '').trim();
              }
            }
            if (step.dropOriginal) delete copy[col];
            return copy;
          });
          break;
        }

        case 'merge': {
          const colsToMerge = (step.columns || []).filter(c => columns.includes(c));
          if (colsToMerge.length < 2) throw new Error('Select at least 2 columns to merge.');
          const sep = step.separator ?? ' ';
          const newName = String(step.newName || 'Merged').trim();
          if (!columns.includes(newName)) columns.push(newName);
          rows = rows.map(r => {
            const copy = { ...r };
            copy[newName] = colsToMerge.map(c => String(copy[c] ?? '').trim()).filter(Boolean).join(sep);
            if (step.dropOriginals) {
              for (const c of colsToMerge) {
                if (c !== newName) delete copy[c];
              }
            }
            return copy;
          });
          if (step.dropOriginals) {
            const dropSet = new Set(colsToMerge.filter(c => c !== newName));
            columns = columns.filter(c => !dropSet.has(c));
          }
          break;
        }

        case 'calculated': {
          const newName = String(step.newName || '').trim();
          if (!newName) throw new Error('Enter a name for the calculated column.');
          const evalFn = compileFormula(step.formula);
          if (!columns.includes(newName)) columns.push(newName);
          rows = rows.map(r => {
            const copy = { ...r };
            let val = evalFn(copy);
            if (typeof val === 'number') {
              if (!Number.isFinite(val)) val = '';
              else if (!Number.isInteger(val)) val = Math.round(val * 10000) / 10000;
            }
            copy[newName] = val;
            return copy;
          });
          break;
        }

        case 'groupBy': {
          const groupCols = (step.groupColumns || []).filter(c => columns.includes(c));
          const aggs = step.aggregations || [];
          if (!groupCols.length) throw new Error('Choose at least one Group By column.');
          if (!aggs.length) throw new Error('Add at least one aggregation.');

          const buckets = new Map();
          for (const r of rows) {
            const key = groupCols.map(c => String(r[c] ?? '')).join('\x1f');
            if (!buckets.has(key)) buckets.set(key, { keyRow: groupCols.reduce((o, c) => ((o[c] = r[c]), o), {}), rows: [] });
            buckets.get(key).rows.push(r);
          }

          const newCols = [...groupCols];
          const aggDefs = aggs.map(a => {
            const colName = (a.alias || '').trim() || (a.agg === 'count' ? 'RowCount' : `${a.agg.toUpperCase()}_${a.column}`);
            if (!newCols.includes(colName)) newCols.push(colName);
            return { ...a, colName };
          });

          const outRows = [];
          for (const { keyRow, rows: grpRows } of buckets.values()) {
            const out = { ...keyRow };
            for (const def of aggDefs) {
              if (def.agg === 'count') out[def.colName] = grpRows.length;
              else out[def.colName] = computeAgg(grpRows.map(rr => rr[def.column]), def.agg);
            }
            outRows.push(out);
          }

          columns = newCols;
          rows = outRows;
          break;
        }

        case 'join': {
          if (step.rightDatasetId === selfId) throw new Error('Cannot join a table to itself.');
          const rightDs = allDatasets.find(d => d.id === step.rightDatasetId);
          if (!rightDs) throw new Error('Target join table is no longer loaded.');
          const lKey = step.leftKey;
          const rKey = step.rightKey;
          if (!columns.includes(lKey)) throw new Error(`Left key "${lKey}" not found.`);
          if (!rightDs.columns.includes(rKey)) throw new Error(`Right key "${rKey}" not found.`);

          const joinType = step.joinType || 'left';
          const suffix = step.suffix || `_${rightDs.name.replace(/[^a-z0-9]+/gi, '_')}`;
          const normKey = v => String(v ?? '').trim().toLowerCase();

          // Map colliding right column names
          const rColMap = {};
          const addedCols = [];
          for (const rc of rightDs.columns) {
            if (rc === rKey && joinType !== 'right' && joinType !== 'full') continue;
            const outName = columns.includes(rc) ? `${rc}${suffix}` : rc;
            rColMap[rc] = outName;
            if (!columns.includes(outName)) addedCols.push(outName);
          }

          const rightIndex = new Map();
          for (const rr of rightDs.rows) {
            const k = normKey(rr[rKey]);
            if (!rightIndex.has(k)) rightIndex.set(k, []);
            rightIndex.get(k).push(rr);
          }

          const matchedRightKeys = new Set();
          const joined = [];

          for (const lr of rows) {
            const k = normKey(lr[lKey]);
            const matches = rightIndex.get(k) || [];
            if (matches.length) {
              matchedRightKeys.add(k);
              for (const rr of matches) {
                const out = { ...lr };
                for (const [rc, outName] of Object.entries(rColMap)) {
                  out[outName] = rr[rc] ?? '';
                }
                joined.push(out);
              }
            } else if (joinType === 'left' || joinType === 'full') {
              const out = { ...lr };
              for (const outName of Object.values(rColMap)) out[outName] = '';
              joined.push(out);
            }
          }

          if (joinType === 'right' || joinType === 'full') {
            for (const rr of rightDs.rows) {
              const k = normKey(rr[rKey]);
              if (matchedRightKeys.has(k)) continue;
              const out = {};
              for (const lc of columns) out[lc] = '';
              for (const [rc, outName] of Object.entries(rColMap)) out[outName] = rr[rc] ?? '';
              joined.push(out);
            }
          }

          columns = [...columns, ...addedCols];
          rows = joined;
          break;
        }

        default:
          break;
      }

      stepMeta[step.id] = { rowCount: rows.length, colCount: columns.length };
    } catch (err) {
      stepMeta[step.id] = { rowCount: rows.length, colCount: columns.length, error: err.message };
    }
  }

  return { columns, rows, stepMeta };
}
