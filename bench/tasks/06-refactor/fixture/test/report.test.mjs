import assert from 'node:assert';
import { test } from 'node:test';
import { generateReport } from '../src/report.js';

test('empty report', () => {
  assert.match(generateReport({ sales: [] }), /No sales\./);
});
