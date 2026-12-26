import test from 'node:test';
import assert from 'node:assert/strict';
import { compileFormula, executeTransformSteps } from '../js/transforms.js';

test('formulas calculate using named columns without evaluating JavaScript', () => {
  const formula = compileFormula('IF([Units] > 0, ROUND([Revenue] / [Units], 2), 0)');
  assert.equal(formula({ Units: 3, Revenue: 10 }), 3.33);
  assert.equal(formula({ Units: 0, Revenue: 10 }), 0);
  assert.throws(() => compileFormula('window.alert(1)'), /Unexpected/);
});

test('disabled steps preserve source data and step errors remain visible', () => {
  const source = [{ Name: '  North  ', Sales: 10 }];
  const result = executeTransformSteps(['Name', 'Sales'], source, [
    { id: 'st_1', type: 'trim', enabled: true },
    { id: 'st_2', type: 'filter', column: 'Sales', operator: 'gt', value: 100, enabled: false },
    { id: 'st_3', type: 'sort', column: 'Missing', enabled: true },
  ]);
  assert.equal(result.rows[0].Name, 'North');
  assert.equal(source[0].Name, '  North  ');
  assert.match(result.stepMeta.st_3.error, /not found/);
});
