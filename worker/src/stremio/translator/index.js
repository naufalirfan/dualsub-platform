import { sha256Hex } from '../../lib/crypto.js';
import { getLanguage } from '../languages.js';

const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const GROQ_URL = 'https://api.groq.com/openai/v1/chat/completions';

async function callGemini({ apiKey, model, prompt, jsonMode = true, timeoutMs = 22000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${GEMINI_BASE}/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.2,
          ...(jsonMode ? { responseMimeType: 'application/json' } : {})
        }
      }),
      signal: controller.signal
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error?.message || `Gemini HTTP ${res.status}`);
    return data?.candidates?.[0]?.content?.parts?.[0]?.text || '';
  } finally {
    clearTimeout(timer);
  }
}

async function callGroq({ apiKey, model, prompt, jsonMode = true, timeoutMs = 22000 }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(GROQ_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [
          { role: 'system', content: 'You are a professional subtitle translator and language tutor. Output ONLY valid JSON.' },
          { role: 'user', content: prompt }
        ],
        temperature: 0.2,
        max_tokens: 4096,
        ...(jsonMode ? { response_format: { type: 'json_object' } } : {})
      }),
      signal: controller.signal
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) throw new Error(data?.error?.message || `Groq HTTP ${res.status}`);
    return data?.choices?.[0]?.message?.content || '';
  } finally {
    clearTimeout(timer);
  }
}

async function callAiJson({ prompt, config }) {
  const provider = config.aiProvider || 'auto';
  const hasGemini = Boolean(config.geminiApiKey);
  const hasGroq = Boolean(config.groqApiKey);

  if (!hasGemini && !hasGroq) {
    throw new Error('No AI API key configured');
  }

  const order =
    provider === 'groq'
      ? ['groq', 'gemini']
      : ['gemini', 'groq'];

  let lastErr = null;
  for (const p of order) {
    try {
      if (p === 'gemini' && hasGemini) {
        const raw = await callGemini({ apiKey: config.geminiApiKey, model: config.geminiModel || 'gemini-2.5-flash', prompt });
        return JSON.parse(raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim());
      }
      if (p === 'groq' && hasGroq) {
        const raw = await callGroq({ apiKey: config.groqApiKey, model: config.groqModel || 'llama-3.3-70b-versatile', prompt });
        return JSON.parse(raw.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim());
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr || new Error('AI call failed');
}

/**
 * Scene-aware batch translation with D1 persistent cache.
 * Sends neighboring lines as scene context so idioms & dialogue feel natural.
 */
export async function translateLinesSmart({ lines, sourceLang, targetLang, config, db }) {
  const srcName = getLanguage(sourceLang).name;
  const tgtName = getLanguage(targetLang).name;

  // 1. Check D1 cache for exact batch hash
  const cacheKey = await sha256Hex(`tr:${sourceLang}:${targetLang}:${JSON.stringify(lines)}`);
  if (db) {
    const cached = await db.prepare('SELECT translated_json FROM translation_cache WHERE cache_key = ?').bind(cacheKey).first();
    if (cached?.translated_json) {
      try {
        return { translated: JSON.parse(cached.translated_json), cached: true };
      } catch {
        // ignore corrupt cache
      }
    }
  }

  // 2. Chunk into scene-sized batches (45 lines per chunk)
  const chunkSize = 45;
  const results = new Array(lines.length);
  const chunks = [];
  for (let i = 0; i < lines.length; i += chunkSize) {
    chunks.push({ start: i, texts: lines.slice(i, i + chunkSize) });
  }

  await Promise.all(
    chunks.map(async (chunk) => {
      const payload = {};
      chunk.texts.forEach((t, idx) => {
        payload[String(idx)] = t;
      });
      const prompt = [
        `You are a professional scene-aware film/series subtitle translator.`,
        `Translate each consecutive dialogue line from ${srcName} into natural, idiomatic, concise ${tgtName}.`,
        `Read surrounding lines as scene context so idioms, tone, and pronouns match the scene.`,
        `Return ONLY a JSON object with exact numeric string keys "0" to "${chunk.texts.length - 1}".`,
        `Input JSON:`,
        JSON.stringify(payload)
      ].join('\n');

      try {
        const parsed = await callAiJson({ prompt, config });
        chunk.texts.forEach((orig, idx) => {
          const val = parsed?.[String(idx)];
          results[chunk.start + idx] = typeof val === 'string' && val.trim() ? val.trim() : orig;
        });
      } catch {
        chunk.texts.forEach((orig, idx) => {
          results[chunk.start + idx] = orig;
        });
      }
    })
  );

  if (db) {
    await db
      .prepare('INSERT OR REPLACE INTO translation_cache (cache_key, source_lang, target_lang, translated_json, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(cacheKey, sourceLang, targetLang, JSON.stringify(results), Date.now())
      .run()
      .catch(() => {});
  }

  return { translated: results, cached: false };
}

/**
 * Contextual 1-click dictionary for Browser Extension & Vocab Deck
 */
export async function defineWordInContext({ word, sentence, sourceLang, targetLang, config, db }) {
  const cleanWord = String(word || '').trim().slice(0, 64);
  const cleanSentence = String(sentence || '').trim().slice(0, 400);
  const srcName = getLanguage(sourceLang).name;
  const tgtName = getLanguage(targetLang).name;

  const cacheKey = await sha256Hex(`def:${sourceLang}:${targetLang}:${cleanWord.toLowerCase()}:${cleanSentence.toLowerCase()}`);
  if (db) {
    const cached = await db.prepare('SELECT result_json FROM dictionary_cache WHERE cache_key = ?').bind(cacheKey).first();
    if (cached?.result_json) {
      try {
        return { ...JSON.parse(cached.result_json), cached: true };
      } catch {
        // ignore
      }
    }
  }

  const prompt = [
    `Explain the ${srcName} word "${cleanWord}" in the context of this subtitle sentence: "${cleanSentence}".`,
    `Target explanation language: ${tgtName}.`,
    `Return ONLY valid JSON with exact fields:`,
    `{"word":"${cleanWord}","translation":"concise meaning in context","pronunciation":"IPA or phonetic reading","partOfSpeech":"noun/verb/etc","nuance":"1 short sentence explaining usage in this scene","example":"short natural example sentence"}`
  ].join('\n');

  const parsed = await callAiJson({ prompt, config });
  const result = {
    word: parsed?.word || cleanWord,
    translation: parsed?.translation || cleanWord,
    pronunciation: parsed?.pronunciation || '',
    partOfSpeech: parsed?.partOfSpeech || '',
    nuance: parsed?.nuance || '',
    example: parsed?.example || ''
  };

  if (db) {
    await db
      .prepare('INSERT OR REPLACE INTO dictionary_cache (cache_key, word, source_lang, target_lang, result_json, created_at) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(cacheKey, cleanWord, sourceLang, targetLang, JSON.stringify(result), Date.now())
      .run()
      .catch(() => {});
  }

  return { ...result, cached: false };
}
