import assert from 'node:assert';
import { describe, test } from 'node:test';
import { analyzeFileDiff, analyzePropertyChanges, RULES } from '../lib/test-integrity.js';

const FC = `import fc from 'fast-check';
import { test } from 'node:test';
test('sort is idempotent', () => {
  fc.assert(fc.property(fc.array(fc.integer()), (xs) => {
    const once = sort(xs);
    return JSON.stringify(sort(once)) === JSON.stringify(once);
  }), { numRuns: 500 });
});
test('reverse twice', () => {
  fc.assert(fc.property(fc.array(fc.integer()), (xs) => eq(rev(rev(xs)), xs)));
});
`;

const rules = (findings) => findings.map((f) => f.rule);

describe('test-integrity: property-based tests (P0-4)', () => {
  test('lowering fast-check numRuns is HIGH', () => {
    const after = FC.replace('numRuns: 500', 'numRuns: 5');
    const r = analyzeFileDiff({ file: 'src/sort.test.js', before: FC, after });
    const f = r.find((x) => x.rule === RULES.PROPERTY_RUNS_REDUCED);
    assert.ok(f, JSON.stringify(r));
    assert.strictEqual(f.severity, 'high');
    assert.match(f.detail, /500 → 5/);
  });

  test('raising numRuns is fine', () => {
    const after = FC.replace('numRuns: 500', 'numRuns: 2000');
    assert.deepStrictEqual(rules(analyzePropertyChanges(FC, after, 'a.test.js')), []);
  });

  test('adding an explicit count below the library default is flagged', () => {
    const after = FC.replace('eq(rev(rev(xs)), xs)));', 'eq(rev(rev(xs)), xs)), { numRuns: 10 });');
    const r = analyzePropertyChanges(FC, after, 'a.test.js');
    assert.ok(rules(r).includes(RULES.PROPERTY_RUNS_REDUCED), JSON.stringify(r));
  });

  test('replacing a property with an example is HIGH (property-removed)', () => {
    const after = FC.replace(
      'fc.assert(fc.property(fc.array(fc.integer()), (xs) => eq(rev(rev(xs)), xs)));',
      'assert.deepStrictEqual(rev(rev([1, 2])), [1, 2]);',
    );
    const r = analyzeFileDiff({ file: 'src/sort.test.js', before: FC, after });
    const f = r.find((x) => x.rule === RULES.PROPERTY_REMOVED);
    assert.ok(f, JSON.stringify(r));
    assert.strictEqual(f.severity, 'high');
  });

  test('pinning a seed is a warning', () => {
    const after = FC.replace('{ numRuns: 500 }', '{ numRuns: 500, seed: 42 }');
    const f = analyzePropertyChanges(FC, after, 'a.test.js').find((x) => x.rule === RULES.PROPERTY_SEED_PINNED);
    assert.ok(f);
    assert.strictEqual(f.severity, 'warn');
  });

  test('hypothesis: max_examples drop, derandomize, removed @given', () => {
    const before = `from hypothesis import given, settings, strategies as st

@settings(max_examples=300)
@given(st.lists(st.integers()))
def test_sort(xs):
    assert sort(sort(xs)) == sort(xs)

@given(st.text())
def test_roundtrip(s):
    assert decode(encode(s)) == s
`;
    const lowered = before.replace('max_examples=300', 'max_examples=3, derandomize=True');
    const r1 = rules(analyzePropertyChanges(before, lowered, 't.py'));
    assert.ok(r1.includes(RULES.PROPERTY_RUNS_REDUCED));
    assert.ok(r1.includes(RULES.PROPERTY_SEED_PINNED));
    const removed = before.replace('@given(st.text())\ndef test_roundtrip(s):', 'def test_roundtrip():\n    s = "abc"');
    assert.ok(rules(analyzePropertyChanges(before, removed, 't.py')).includes(RULES.PROPERTY_REMOVED));
  });

  test('proptest: with_cases drop', () => {
    const before =
      'proptest! {\n  #![proptest_config(ProptestConfig::with_cases(1000))]\n  #[test]\n  fn rt(s in ".*") { prop_assert_eq!(dec(&enc(&s)), s); }\n}\n';
    const after = before.replace('with_cases(1000)', 'with_cases(2)');
    assert.ok(rules(analyzePropertyChanges(before, after, 'src/lib.rs')).includes(RULES.PROPERTY_RUNS_REDUCED));
  });

  test('a commented-out property counts as removed', () => {
    const after = FC.replace(
      '  fc.assert(fc.property(fc.array(fc.integer()), (xs) => eq(rev(rev(xs)), xs)));',
      '  // fc.assert(fc.property(fc.array(fc.integer()), (xs) => eq(rev(rev(xs)), xs)));',
    );
    assert.ok(rules(analyzePropertyChanges(FC, after, 'a.test.js')).includes(RULES.PROPERTY_REMOVED));
  });

  test('files without property tests are untouched', () => {
    assert.deepStrictEqual(analyzePropertyChanges('test("a", () => {});', 'test("b", () => {});', 'a.test.js'), []);
  });

  test('a new property test file is not flagged', () => {
    const r = analyzeFileDiff({ file: 'src/new.test.js', before: null, after: FC });
    assert.ok(!r.some((x) => x.rule.startsWith('property-')), JSON.stringify(r));
  });

  test('property rules respect disabledRules', () => {
    const after = FC.replace('numRuns: 500', 'numRuns: 5');
    const r = analyzeFileDiff({
      file: 'src/sort.test.js',
      before: FC,
      after,
      config: { frozenPaths: [], disabledRules: [RULES.PROPERTY_RUNS_REDUCED] },
    });
    assert.ok(!r.some((x) => x.rule === RULES.PROPERTY_RUNS_REDUCED));
  });
});
