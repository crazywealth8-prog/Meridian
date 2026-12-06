import { GoogleGenAI } from '@google/genai';
import { verifyPasscodeHeader } from './auth.ts';
import type { HttpLikeRequest, HttpLikeResponse } from './syncCore.ts';

const GEMINI_MODEL = 'gemini-3.5-flash-lite';
const GROQ_MODEL = 'openai/gpt-oss-120b';
const GROQ_ENDPOINT = 'https://api.groq.com/openai/v1/chat/completions';
const MAX_PROMPT_CHARS = 16000;
const MAX_CONTEXT_CHARS = 32000;

export type AiMode = 'deep' | 'fast';
export type AiEngine = 'gemini' | 'groq';

function parseBody(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === 'string') {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, unknown>)
        : null;
    } catch {
      return null;
    }
  }
  if (typeof raw === 'object' && !Array.isArray(raw)) {
    return raw as Record<string, unknown>;
  }
  return null;
}

function buildSystemInstruction(mode: AiMode): string {
  if (mode === 'fast') {
    return (
      'You are Meridian Fast Command Parser for a quiet-luxury personal daily command center. ' +
      'Respond with utmost precision, zero fluff, and zero emojis. ' +
      'When the prompt requests JSON output, return ONLY valid raw JSON with no markdown fences or commentary.'
    );
  }
  return (
    'You are Meridian Concierge, a refined editorial executive assistant for a quiet-luxury personal daily command center. ' +
    'Write with Swiss architectural restraint: concise, lucid, structured, and warm without filler, hype, or emojis. ' +
    'Use plain text or clean typographic dashes (—) instead of ornate markdown or emojis.'
  );
}

function composeUserPrompt(prompt: string, context?: unknown): string {
  if (!context || typeof context !== 'object') {
    return prompt;
  }
  let serialized = '';
  try {
    serialized = JSON.stringify(context);
  } catch {
    return prompt;
  }
  if (!serialized || serialized === '{}') return prompt;
  const bounded =
    serialized.length > MAX_CONTEXT_CHARS
      ? serialized.slice(0, MAX_CONTEXT_CHARS) + '...(truncated)'
      : serialized;
  return `Workspace Context (JSON):\n${bounded}\n\nRequest:\n${prompt}`;
}

async function callGemini(mode: AiMode, userContent: string): Promise<string> {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured.');
  }
  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
  const response = await ai.models.generateContent({
    model: GEMINI_MODEL,
    contents: userContent,
    config: {
      systemInstruction: buildSystemInstruction(mode),
    },
  });
  const text = (response.text || '').trim();
  if (!text) {
    throw new Error('Gemini returned an empty response.');
  }
  return text;
}

async function callGroq(mode: AiMode, userContent: string): Promise<string> {
  const apiKey = (process.env.GROQ_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GROQ_API_KEY') {
    throw new Error('GROQ_API_KEY is not configured.');
  }
  const resp = await fetch(GROQ_ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${apiKey}`,
    },
    body: JSON.stringify({
      model: GROQ_MODEL,
      messages: [
        { role: 'system', content: buildSystemInstruction(mode) },
        { role: 'user', content: userContent },
      ],
      temperature: mode === 'fast' ? 0.15 : 0.45,
      max_tokens: mode === 'fast' ? 512 : 1200,
    }),
  });

  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Groq API returned HTTP ${resp.status}: ${errText.slice(0, 200)}`);
  }

  const data = (await resp.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const text = (data?.choices?.[0]?.message?.content || '').trim();
  if (!text) {
    throw new Error('Groq returned an empty response.');
  }
  return text;
}

export async function handleAiRequest(req: HttpLikeRequest, res: HttpLikeResponse) {
  if (res.setHeader) {
    res.setHeader('Cache-Control', 'no-store');
  }

  const method = (req.method || 'POST').toUpperCase();
  if (method !== 'POST') {
    return res.status(405).json({ error: 'Method not allowed. Use POST.' });
  }

  const auth = verifyPasscodeHeader(req.headers['x-meridian-passcode']);
  if (!auth.ok || !auth.userId) {
    return res.status(auth.status).json({
      error: auth.error || 'Unauthorized.',
      needsSetup: Boolean(auth.needsSetup),
    });
  }

  const body = parseBody(req.body);
  if (!body) {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  const mode: AiMode | null =
    body.mode === 'deep' || body.mode === 'fast' ? body.mode : null;
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';

  if (!mode) {
    return res.status(400).json({ error: 'Field "mode" must be "deep" or "fast".' });
  }
  if (!prompt || prompt.length > MAX_PROMPT_CHARS) {
    return res.status(400).json({
      error: `Field "prompt" is required and must be under ${MAX_PROMPT_CHARS} characters.`,
    });
  }

  const userContent = composeUserPrompt(prompt, body.context);

  const order: AiEngine[] = mode === 'deep' ? ['gemini', 'groq'] : ['groq', 'gemini'];
  const errors: string[] = [];

  for (const engine of order) {
    try {
      const reply =
        engine === 'gemini'
          ? await callGemini(mode, userContent)
          : await callGroq(mode, userContent);
      return res.status(200).json({ reply, engine, userId: auth.userId });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upstream AI engine error';
      errors.push(`${engine}: ${message}`);
      console.warn(`[Meridian AI] ${engine} failed (${mode} mode), attempting fallback:`, message);
    }
  }

  return res.status(503).json({
    error:
      'Both AI engines are currently unavailable. Ensure GEMINI_API_KEY and/or GROQ_API_KEY are configured on the server.',
    details: errors.length > 0 ? 'Upstream engines failed or are unconfigured.' : undefined,
  });
}
