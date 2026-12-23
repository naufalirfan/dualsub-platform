import { Hono } from 'hono';
import { randomToken } from '../lib/crypto.js';
import { evaluateLicense, getLicenseByToken } from '../lib/licenses.js';
import { getSessionUser } from './auth.js';

export const vocabRoutes = new Hono();

async function resolveVocabUser(c) {
  // Accept either web session JWT or extension X-License-Token
  const licToken = c.req.header('X-License-Token') || '';
  if (licToken) {
    const row = await getLicenseByToken(c.env.DB, licToken);
    if (row && evaluateLicense(row).valid) {
      return { id: row.user_id, email: row.email };
    }
  }
  return await getSessionUser(c);
}

vocabRoutes.get('/', async (c) => {
  const user = await resolveVocabUser(c);
  if (!user) return c.json({ ok: false, error: 'Silakan login terlebih dahulu.' }, 401);

  const dueOnly = c.req.query('due') === '1';
  const stmt = dueOnly
    ? c.env.DB.prepare('SELECT * FROM vocab_cards WHERE user_id = ? AND next_review_at <= ? ORDER BY next_review_at ASC LIMIT 100').bind(user.id, Date.now())
    : c.env.DB.prepare('SELECT * FROM vocab_cards WHERE user_id = ? ORDER BY created_at DESC LIMIT 200').bind(user.id);

  const { results } = await stmt.all();
  return c.json({ ok: true, cards: results || [] });
});

vocabRoutes.post('/', async (c) => {
  const user = await resolveVocabUser(c);
  if (!user) return c.json({ ok: false, error: 'Silakan login terlebih dahulu.' }, 401);

  const body = await c.req.json().catch(() => ({}));
  const word = String(body.word || '').trim().slice(0, 80);
  const translation = String(body.translation || '').trim().slice(0, 200);
  if (!word || !translation) {
    return c.json({ ok: false, error: 'Kata dan terjemahan wajib diisi.' }, 400);
  }

  const now = Date.now();
  const id = randomToken('voc_', 10);
  await c.env.DB.prepare(
    `INSERT INTO vocab_cards
     (id, user_id, word, translation, pronunciation, context_sentence, context_translation, source_lang, target_lang, platform, media_title, mastery_level, next_review_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
  )
    .bind(
      id,
      user.id,
      word,
      translation,
      String(body.pronunciation || '').slice(0, 80),
      String(body.contextSentence || '').slice(0, 320),
      String(body.contextTranslation || '').slice(0, 320),
      String(body.sourceLang || 'en').slice(0, 10),
      String(body.targetLang || 'id').slice(0, 10),
      String(body.platform || 'web').slice(0, 24),
      String(body.mediaTitle || '').slice(0, 120),
      now,
      now
    )
    .run();

  return c.json({ ok: true, id });
});

/**
 * Spaced-repetition review update:
 * grade: 'again' (reset 10 min) | 'good' (+1d, 3d, 7d, 14d, 30d) | 'easy' (+2 levels)
 */
vocabRoutes.patch('/:id', async (c) => {
  const user = await resolveVocabUser(c);
  if (!user) return c.json({ ok: false, error: 'Unauthorized' }, 401);

  const cardId = c.req.param('id');
  const card = await c.env.DB.prepare('SELECT * FROM vocab_cards WHERE id = ? AND user_id = ?').bind(cardId, user.id).first();
  if (!card) return c.json({ ok: false, error: 'Kartu tidak ditemukan.' }, 404);

  const body = await c.req.json().catch(() => ({}));
  const grade = body.grade || 'good';
  const intervalsDays = [1, 3, 7, 14, 30, 60];

  let nextLevel = Number(card.mastery_level || 0);
  let nextReviewAt = Date.now() + 10 * 60 * 1000;

  if (grade === 'again') {
    nextLevel = 0;
  } else if (grade === 'easy') {
    nextLevel = Math.min(intervalsDays.length - 1, nextLevel + 2);
    nextReviewAt = Date.now() + intervalsDays[nextLevel] * 86400000;
  } else {
    nextLevel = Math.min(intervalsDays.length - 1, nextLevel + 1);
    nextReviewAt = Date.now() + intervalsDays[nextLevel] * 86400000;
  }

  await c.env.DB.prepare('UPDATE vocab_cards SET mastery_level = ?, next_review_at = ? WHERE id = ? AND user_id = ?')
    .bind(nextLevel, nextReviewAt, cardId, user.id)
    .run();

  return c.json({ ok: true, mastery_level: nextLevel, next_review_at: nextReviewAt });
});

vocabRoutes.delete('/:id', async (c) => {
  const user = await resolveVocabUser(c);
  if (!user) return c.json({ ok: false, error: 'Unauthorized' }, 401);
  await c.env.DB.prepare('DELETE FROM vocab_cards WHERE id = ? AND user_id = ?').bind(c.req.param('id'), user.id).run();
  return c.json({ ok: true });
});
