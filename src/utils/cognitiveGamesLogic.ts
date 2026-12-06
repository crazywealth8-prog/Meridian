/**
 * Pure cognitive game generators & scoring utilities mirrored in index.html.
 * Verified deterministically via node:test.
 */

export type Rng = () => number;

export function shuffleWithRng<T>(items: T[], rng: Rng = Math.random): T[] {
  const arr = items.slice();
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export interface SpatialPatternSpec {
  gridSize: number;
  targets: number[];
  previewMs: number;
}

export function generateSpatialPattern(level: number, rng: Rng = Math.random): SpatialPatternSpec {
  const lvl = Math.max(1, Math.floor(level));
  const gridSize = lvl <= 2 ? 3 : lvl <= 6 ? 4 : 5;
  const totalCells = gridSize * gridSize;
  const targetCount = Math.min(totalCells - 2, Math.min(3 + lvl - 1, 12));
  const indices = Array.from({ length: totalCells }, (_, i) => i);
  const targets = shuffleWithRng(indices, rng).slice(0, targetCount).sort((a, b) => a - b);
  const previewMs = Math.max(1150, 1750 - lvl * 55);
  return { gridSize, targets, previewMs };
}

export interface SequencePuzzle {
  terms: number[];
  answer: number;
  choices: number[];
  rule: string;
}

export function generateSequencePuzzle(tier: 1 | 2 | 3, rng: Rng = Math.random): SequencePuzzle {
  const pickInt = (min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min;
  let terms: number[] = [];
  let answer = 0;
  let rule = '';

  const variant = pickInt(0, tier === 1 ? 2 : tier === 2 ? 3 : 4);

  if (variant === 0) {
    // Arithmetic progression
    const start = pickInt(3, 24);
    const step = pickInt(tier === 1 ? 2 : 5, tier === 1 ? 9 : 17) * (rng() < 0.25 ? -1 : 1);
    terms = [0, 1, 2, 3, 4].map((i) => start + i * step);
    answer = start + 5 * step;
    rule = `Constant step of ${step > 0 ? '+' + step : step}`;
  } else if (variant === 1) {
    // Growing step (second-order arithmetic)
    const start = pickInt(2, 15);
    const step0 = pickInt(2, 5);
    const delta = pickInt(1, tier === 1 ? 2 : 4);
    let cur = start;
    terms = [cur];
    for (let i = 0; i < 4; i++) {
      cur += step0 + i * delta;
      terms.push(cur);
    }
    answer = cur + step0 + 4 * delta;
    rule = `Differences grow by +${delta} each step`;
  } else if (variant === 2) {
    // Geometric or doubling + offset
    const start = pickInt(2, 6);
    const mult = 2;
    const offset = tier === 1 ? 0 : pickInt(1, 3);
    let cur = start;
    terms = [cur];
    for (let i = 0; i < 3; i++) {
      cur = cur * mult + offset;
      terms.push(cur);
    }
    answer = cur * mult + offset;
    rule = offset === 0 ? `Multiply previous term by ${mult}` : `Multiply by ${mult}, then add ${offset}`;
  } else if (variant === 3) {
    // Fibonacci-style sum of previous two
    const a = pickInt(2, 9);
    const b = pickInt(3, 11);
    terms = [a, b];
    for (let i = 2; i < 5; i++) {
      terms.push(terms[i - 1] + terms[i - 2]);
    }
    answer = terms[4] + terms[3];
    rule = 'Each term equals the sum of the preceding two';
  } else {
    // Alternating two-step rule (+a, -b) or squares + k
    const base = pickInt(2, 6);
    const shift = pickInt(1, 7);
    terms = [0, 1, 2, 3, 4].map((i) => (base + i) * (base + i) + shift);
    answer = (base + 5) * (base + 5) + shift;
    rule = `Consecutive squares starting at ${base}² plus ${shift}`;
  }

  const distractors = new Set<number>([answer]);
  const spreads = [-4, -3, -2, -1, 1, 2, 3, 4, 6, -6, 8, -8, 10, -10];
  const shuffledSpreads = shuffleWithRng(spreads, rng);
  for (const d of shuffledSpreads) {
    if (distractors.size >= 4) break;
    const cand = answer + d;
    if (cand !== answer) distractors.add(cand);
  }
  while (distractors.size < 4) {
    distractors.add(answer + distractors.size * 3 + 1);
  }

  return {
    terms,
    answer,
    choices: shuffleWithRng(Array.from(distractors), rng),
    rule,
  };
}

export interface ArithmeticProblem {
  prompt: string;
  answer: number;
  choices: number[];
}

export function generateArithmeticProblem(
  tier: 'foundation' | 'executive' | 'master',
  rng: Rng = Math.random
): ArithmeticProblem {
  const pickInt = (min: number, max: number) => Math.floor(rng() * (max - min + 1)) + min;
  let prompt = '';
  let answer = 0;

  if (tier === 'foundation') {
    const op = pickInt(0, 2);
    if (op === 0) {
      const a = pickInt(12, 48);
      const b = pickInt(7, 39);
      prompt = `${a} + ${b}`;
      answer = a + b;
    } else if (op === 1) {
      const a = pickInt(25, 85);
      const b = pickInt(6, a - 4);
      prompt = `${a} − ${b}`;
      answer = a - b;
    } else {
      const a = pickInt(4, 12);
      const b = pickInt(3, 9);
      prompt = `${a} × ${b}`;
      answer = a * b;
    }
  } else if (tier === 'executive') {
    const op = pickInt(0, 3);
    if (op === 0) {
      const a = pickInt(34, 128);
      const b = pickInt(27, 94);
      prompt = `${a} + ${b}`;
      answer = a + b;
    } else if (op === 1) {
      const a = pickInt(12, 24);
      const b = pickInt(4, 12);
      prompt = `${a} × ${b}`;
      answer = a * b;
    } else if (op === 2) {
      const divisor = pickInt(4, 12);
      const quotient = pickInt(6, 18);
      prompt = `${divisor * quotient} ÷ ${divisor}`;
      answer = quotient;
    } else {
      const a = pickInt(8, 16);
      const b = pickInt(3, 7);
      const c = pickInt(9, 25);
      prompt = `${a} × ${b} + ${c}`;
      answer = a * b + c;
    }
  } else {
    const op = pickInt(0, 2);
    if (op === 0) {
      const a = pickInt(14, 32);
      const b = pickInt(7, 16);
      prompt = `${a} × ${b}`;
      answer = a * b;
    } else if (op === 1) {
      const pctChoices = [10, 15, 20, 25];
      const pct = pctChoices[pickInt(0, pctChoices.length - 1)];
      const base = pickInt(4, 24) * 20;
      prompt = `${pct}% of ${base}`;
      answer = (pct * base) / 100;
    } else {
      const a = pickInt(9, 19);
      const b = pickInt(5, 11);
      const c = pickInt(12, 42);
      prompt = `${a} × ${b} − ${c}`;
      answer = a * b - c;
    }
  }

  const distractors = new Set<number>([answer]);
  const offsets = shuffleWithRng([-10, -4, -3, -2, -1, 1, 2, 3, 4, 10, 6, -6], rng);
  for (const off of offsets) {
    if (distractors.size >= 4) break;
    const cand = answer + off;
    if (cand > 0 || answer <= 0) distractors.add(cand);
  }
  while (distractors.size < 4) {
    distractors.add(answer + distractors.size + 5);
  }

  return {
    prompt,
    answer,
    choices: shuffleWithRng(Array.from(distractors), rng),
  };
}

export function generateSchulteBoard(size: 4 | 5, rng: Rng = Math.random): number[] {
  const total = size * size;
  const nums = Array.from({ length: total }, (_, i) => i + 1);
  return shuffleWithRng(nums, rng);
}
