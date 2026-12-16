/**
 * Pure domain logic mirrored in Meridian's self-contained index.html.
 * Tested deterministically via node:test before browser verification.
 */

export function formatDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatTimerSeconds(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(clamped / 60);
  const secs = clamped % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function computeHeatmapLevel(ratio: number): 0 | 1 | 2 | 3 | 4 {
  if (!Number.isFinite(ratio) || ratio <= 0) return 0;
  if (ratio <= 0.25) return 1;
  if (ratio <= 0.5) return 2;
  if (ratio <= 0.75) return 3;
  return 4;
}

export interface ExpenseEntry {
  id: string;
  amount: number;
  category: string;
  note?: string;
  date: string; // YYYY-MM-DD
}

export function aggregateWeeklyExpenses(
  expenses: ExpenseEntry[],
  referenceDate: Date = new Date()
): { total: number; byCategory: Array<{ category: string; amount: number; share: number }> } {
  const ref = new Date(referenceDate.getFullYear(), referenceDate.getMonth(), referenceDate.getDate());
  const cutoff = new Date(ref);
  cutoff.setDate(cutoff.getDate() - 6);
  const cutoffKey = formatDateKey(cutoff);
  const refKey = formatDateKey(ref);

  const totals = new Map<string, number>();
  let total = 0;

  for (const item of expenses) {
    if (!item || typeof item.amount !== 'number' || !Number.isFinite(item.amount) || item.amount <= 0) {
      continue;
    }
    if (item.date < cutoffKey || item.date > refKey) {
      continue;
    }
    total += item.amount;
    totals.set(item.category, (totals.get(item.category) ?? 0) + item.amount);
  }

  const byCategory = Array.from(totals.entries())
    .map(([category, amount]) => ({
      category,
      amount: Math.round(amount * 100) / 100,
      share: total > 0 ? amount / total : 0,
    }))
    .sort((a, b) => b.amount - a.amount);

  return {
    total: Math.round(total * 100) / 100,
    byCategory,
  };
}

/**
 * Safe recursive-descent mathematical expression evaluator (zero eval/Function).
 * Supports +, -, *, /, ^, %, parentheses, unary +/-, constants (pi, e),
 * and functions (sqrt, sin, cos, tan, log, ln, abs).
 */
export function evaluateMathExpression(raw: string): number {
  const src = raw
    .replace(/×/g, '*')
    .replace(/÷/g, '/')
    .replace(/−/g, '-')
    .replace(/π/g, 'pi')
    .trim();

  if (!src) {
    throw new Error('Empty expression');
  }

  type Token =
    | { type: 'num'; value: number }
    | { type: 'id'; value: string }
    | { type: 'op'; value: string }
    | { type: 'lparen' }
    | { type: 'rparen' };

  const tokens: Token[] = [];
  let i = 0;

  while (i < src.length) {
    const ch = src[i];
    if (/\s/.test(ch)) {
      i++;
      continue;
    }
    if (/[0-9.]/.test(ch)) {
      let numStr = '';
      let dotCount = 0;
      while (i < src.length && /[0-9.]/.test(src[i])) {
        if (src[i] === '.') dotCount++;
        numStr += src[i++];
      }
      if (dotCount > 1 || numStr === '.') throw new Error('Invalid number');
      tokens.push({ type: 'num', value: Number(numStr) });
      continue;
    }
    if (/[a-zA-Z]/.test(ch)) {
      let id = '';
      while (i < src.length && /[a-zA-Z]/.test(src[i])) {
        id += src[i++].toLowerCase();
      }
      tokens.push({ type: 'id', value: id });
      continue;
    }
    if ('+-*/^%'.includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i++;
      continue;
    }
    if (ch === '(') {
      tokens.push({ type: 'lparen' });
      i++;
      continue;
    }
    if (ch === ')') {
      tokens.push({ type: 'rparen' });
      i++;
      continue;
    }
    throw new Error(`Unexpected character: ${ch}`);
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const consume = () => tokens[pos++];

  function parseExpression(): number {
    let left = parseTerm();
    while (peek()?.type === 'op' && ((peek() as { type: 'op'; value: string }).value === '+' || (peek() as { type: 'op'; value: string }).value === '-')) {
      const op = (consume() as { type: 'op'; value: string }).value;
      const right = parseTerm();
      left = op === '+' ? left + right : left - right;
    }
    return left;
  }

  function parseTerm(): number {
    let left = parsePower();
    while (peek()?.type === 'op' && ['*', '/', '%'].includes((peek() as { type: 'op'; value: string }).value)) {
      const op = (consume() as { type: 'op'; value: string }).value;
      const right = parsePower();
      if (op === '*') left *= right;
      else if (op === '/') {
        if (right === 0) throw new Error('Division by zero');
        left /= right;
      } else {
        left %= right;
      }
    }
    return left;
  }

  function parsePower(): number {
    let base = parseUnary();
    if (peek()?.type === 'op' && (peek() as { type: 'op'; value: string }).value === '^') {
      consume();
      const exp = parsePower();
      base = Math.pow(base, exp);
    }
    return base;
  }

  function parseUnary(): number {
    if (peek()?.type === 'op' && ((peek() as { type: 'op'; value: string }).value === '+' || (peek() as { type: 'op'; value: string }).value === '-')) {
      const op = (consume() as { type: 'op'; value: string }).value;
      const val = parseUnary();
      return op === '-' ? -val : val;
    }
    return parsePrimary();
  }

  function parsePrimary(): number {
    const tok = peek();
    if (!tok) throw new Error('Unexpected end of expression');

    if (tok.type === 'num') {
      consume();
      return tok.value;
    }
    if (tok.type === 'id') {
      consume();
      if (tok.value === 'pi') return Math.PI;
      if (tok.value === 'e') return Math.E;
      if (peek()?.type !== 'lparen') throw new Error(`Expected '(' after ${tok.value}`);
      consume();
      const arg = parseExpression();
      if (peek()?.type !== 'rparen') throw new Error("Missing ')'");
      consume();
      switch (tok.value) {
        case 'sqrt':
          if (arg < 0) throw new Error('Negative sqrt');
          return Math.sqrt(arg);
        case 'sin':
          return Math.sin((arg * Math.PI) / 180);
        case 'cos':
          return Math.cos((arg * Math.PI) / 180);
        case 'tan':
          return Math.tan((arg * Math.PI) / 180);
        case 'log':
          if (arg <= 0) throw new Error('Log domain error');
          return Math.log10(arg);
        case 'ln':
          if (arg <= 0) throw new Error('Ln domain error');
          return Math.log(arg);
        case 'abs':
          return Math.abs(arg);
        default:
          throw new Error(`Unknown function: ${tok.value}`);
      }
    }
    if (tok.type === 'lparen') {
      consume();
      const val = parseExpression();
      if (peek()?.type !== 'rparen') throw new Error("Missing ')'");
      consume();
      return val;
    }
    throw new Error('Unexpected token');
  }

  const result = parseExpression();
  if (pos < tokens.length) {
    throw new Error('Unexpected trailing input');
  }
  if (!Number.isFinite(result)) {
    throw new Error('Result is not finite');
  }
  return Math.round(result * 1e10) / 1e10;
}

export type UnitDomain = 'length' | 'mass' | 'temperature' | 'volume' | 'data';

const LINEAR_FACTORS: Record<Exclude<UnitDomain, 'temperature'>, Record<string, number>> = {
  length: { m: 1, km: 1000, cm: 0.01, mm: 0.001, mi: 1609.344, yd: 0.9144, ft: 0.3048, in: 0.0254 },
  mass: { kg: 1, g: 0.001, mg: 0.000001, lb: 0.45359237, oz: 0.028349523125 },
  volume: { L: 1, mL: 0.001, gal: 3.785411784, qt: 0.946352946, cup: 0.2365882365, floz: 0.0295735295625 },
  data: { B: 1, KB: 1024, MB: 1048576, GB: 1073741824, TB: 1099511627776 },
};

export function convertUnit(value: number, domain: UnitDomain, from: string, to: string): number {
  if (!Number.isFinite(value)) throw new Error('Invalid numeric input');
  if (from === to) return value;

  if (domain === 'temperature') {
    let celsius = value;
    if (from === 'F') celsius = ((value - 32) * 5) / 9;
    else if (from === 'K') celsius = value - 273.15;
    else if (from !== 'C') throw new Error(`Unknown temperature unit: ${from}`);

    if (to === 'C') return Math.round(celsius * 1e6) / 1e6;
    if (to === 'F') return Math.round(((celsius * 9) / 5 + 32) * 1e6) / 1e6;
    if (to === 'K') return Math.round((celsius + 273.15) * 1e6) / 1e6;
    throw new Error(`Unknown temperature unit: ${to}`);
  }

  const table = LINEAR_FACTORS[domain];
  const fromFactor = table[from];
  const toFactor = table[to];
  if (!fromFactor || !toFactor) {
    throw new Error(`Unknown unit pair: ${from} -> ${to}`);
  }
  const base = value * fromFactor;
  return Math.round((base / toFactor) * 1e6) / 1e6;
}

export function validateBackupPayload(raw: unknown): { valid: boolean; reason?: string } {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { valid: false, reason: 'Backup must be a valid JSON object.' };
  }
  const obj = raw as Record<string, unknown>;
  const requiredArrays = ['priorities', 'shortcuts', 'snippets', 'expenses', 'journal'];
  for (const key of requiredArrays) {
    if (key in obj && !Array.isArray(obj[key])) {
      return { valid: false, reason: `Field "${key}" must be an array.` };
    }
  }
  if (
    'theme' in obj &&
    obj.theme !== 'noir' &&
    obj.theme !== 'parchment' &&
    obj.theme !== 'celebration' &&
    obj.theme !== 'victory'
  ) {
    return { valid: false, reason: 'Theme must be "victory", "noir", "parchment", or "celebration".' };
  }
  return { valid: true };
}
