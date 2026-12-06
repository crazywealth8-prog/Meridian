import test from 'node:test';
import assert from 'node:assert/strict';
import {
  generateArithmeticProblem,
  generateSchulteBoard,
  generateSequencePuzzle,
  generateSpatialPattern,
} from './cognitiveGamesLogic';

function seededRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

test('generateSpatialPattern scales grid dimensions and stays within bounds', () => {
  const rng = seededRng(42);
  const lvl1 = generateSpatialPattern(1, rng);
  assert.equal(lvl1.gridSize, 3);
  assert.equal(lvl1.targets.length, 3);
  assert.equal(new Set(lvl1.targets).size, 3);
  assert.ok(lvl1.targets.every((idx) => idx >= 0 && idx < 9));

  const lvl4 = generateSpatialPattern(4, rng);
  assert.equal(lvl4.gridSize, 4);
  assert.equal(lvl4.targets.length, 6);
  assert.ok(lvl4.targets.every((idx) => idx >= 0 && idx < 16));

  const lvl8 = generateSpatialPattern(8, rng);
  assert.equal(lvl8.gridSize, 5);
  assert.ok(lvl8.targets.every((idx) => idx >= 0 && idx < 25));
});

test('generateSequencePuzzle always includes exact answer among 4 distinct choices', () => {
  const rng = seededRng(99);
  for (const tier of [1, 2, 3] as const) {
    for (let i = 0; i < 12; i++) {
      const p = generateSequencePuzzle(tier, rng);
      assert.ok(p.terms.length >= 4);
      assert.equal(p.choices.length, 4);
      assert.equal(new Set(p.choices).size, 4);
      assert.ok(p.choices.includes(p.answer));
      assert.ok(p.rule.length > 0);
    }
  }
});

test('generateArithmeticProblem generates exact integer answers and 4 distinct choices', () => {
  const rng = seededRng(1337);
  for (const tier of ['foundation', 'executive', 'master'] as const) {
    for (let i = 0; i < 12; i++) {
      const prob = generateArithmeticProblem(tier, rng);
      assert.ok(Number.isInteger(prob.answer));
      assert.equal(prob.choices.length, 4);
      assert.equal(new Set(prob.choices).size, 4);
      assert.ok(prob.choices.includes(prob.answer));
      assert.ok(prob.prompt.length >= 5);
    }
  }
});

test('generateSchulteBoard creates complete permutation of 1..N^2', () => {
  const rng = seededRng(7);
  const b4 = generateSchulteBoard(4, rng);
  assert.equal(b4.length, 16);
  assert.deepEqual(b4.slice().sort((a, b) => a - b), Array.from({ length: 16 }, (_, i) => i + 1));

  const b5 = generateSchulteBoard(5, rng);
  assert.equal(b5.length, 25);
  assert.deepEqual(b5.slice().sort((a, b) => a - b), Array.from({ length: 25 }, (_, i) => i + 1));
});
