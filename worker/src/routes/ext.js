import { Hono } from 'hono';
import { evaluateLicense, getLicenseByToken, incrementAiQuota } from '../lib/licenses.js';
import { defineWordInContext, translateLinesSmart } from '../stremio/translator/index.js';

export const extRoutes = new Hono();

async function requireExtensionLicense(c, bodyToken = '') {
  const token =
    bodyToken ||
    c.req.header('X-License-Token') ||
    (c.req.header('Authorization') || '').replace(/^Bearer\s+/i, '').trim();

  if (!token) return { error: 'Token lisensi belum diisi.', status: 401 };
  const row = await getLicenseByToken(c.env.DB, token);
  const info = evaluateLicense(row);
  if (!row || !info.valid) {
    return { error: 'Token lisensi tidak ditemukan.', status: 401 };
  }
  return { row, info, token };
}

extRoutes.post('/verify', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const auth = await requireExtensionLicense(c, body.licenseToken);
  if (auth.error) return c.json({ ok: false, error: auth.error }, auth.status);

  return c.json({
    ok: true,
    email: auth.row.email,
    name: auth.row.name,
    license: auth.info
  });
});

extRoutes.post('/translate-batch', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const auth = await requireExtensionLicense(c, body.licenseToken);
  if (auth.error) return c.json({ ok: false, error: auth.error }, auth.status);
  if (!auth.info.isProActive) {
    return c.json({ ok: false, error: 'Masa Trial / Pro Anda telah berakhir. Upgrade ke Pro untuk AI Translation.' }, 403);
  }

  const lines = Array.isArray(body.lines) ? body.lines.slice(0, 120).map((s) => String(s || '')) : [];
  if (lines.length === 0) return c.json({ ok: true, translated: [], cached: true });

  const sourceLang = String(body.sourceLang || 'en');
  const targetLang = String(body.targetLang || 'id');

  const aiConfig = {
    aiProvider: c.env.DEFAULT_AI_PROVIDER || 'auto',
    geminiApiKey: body.geminiApiKey || c.env.GEMINI_API_KEY || '',
    geminiModel: c.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    groqApiKey: body.groqApiKey || c.env.GROQ_API_KEY || '',
    groqModel: c.env.GROQ_MODEL || 'llama-3.3-70b-versatile'
  };

  try {
    const { translated, cached } = await translateLinesSmart({
      lines,
      sourceLang,
      targetLang,
      config: aiConfig,
      db: c.env.DB
    });
    if (!cached) {
      await incrementAiQuota(c.env.DB, auth.token, 1);
    }
    return c.json({ ok: true, translated, cached });
  } catch (err) {
    return c.json({ ok: false, error: err.message || 'Gagal menerjemahkan batch.' }, 502);
  }
});

extRoutes.post('/define-word', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const auth = await requireExtensionLicense(c, body.licenseToken);
  if (auth.error) return c.json({ ok: false, error: auth.error }, auth.status);
  if (!auth.info.isProActive) {
    return c.json({ ok: false, error: 'Fitur kamus kontekstual memerlukan Trial / Pro aktif.' }, 403);
  }

  const word = String(body.word || '').trim();
  const sentence = String(body.sentence || '').trim();
  if (!word) return c.json({ ok: false, error: 'Kata tidak boleh kosong.' }, 400);

  const aiConfig = {
    aiProvider: c.env.DEFAULT_AI_PROVIDER || 'auto',
    geminiApiKey: body.geminiApiKey || c.env.GEMINI_API_KEY || '',
    geminiModel: c.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    groqApiKey: body.groqApiKey || c.env.GROQ_API_KEY || '',
    groqModel: c.env.GROQ_MODEL || 'llama-3.3-70b-versatile'
  };

  try {
    const result = await defineWordInContext({
      word,
      sentence,
      sourceLang: String(body.sourceLang || 'en'),
      targetLang: String(body.targetLang || 'id'),
      config: aiConfig,
      db: c.env.DB
    });
    return c.json({ ok: true, ...result });
  } catch (err) {
    return c.json({ ok: false, error: err.message || 'Gagal mengambil definisi kata.' }, 502);
  }
});
