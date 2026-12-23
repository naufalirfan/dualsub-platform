import { Hono } from 'hono';
import { hashPassword, randomToken, signJwt, verifyJwt, verifyPassword } from '../lib/crypto.js';
import { evaluateLicense, getLicenseByUserId } from '../lib/licenses.js';

export const authRoutes = new Hono();

function getJwtSecret(env) {
  return env.JWT_SECRET || env.OWNER_SECRET || 'dualsub-dev-secret-change-in-prod';
}

export async function getSessionUser(c) {
  const auth = c.req.header('Authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!token) return null;
  const payload = await verifyJwt(token, getJwtSecret(c.env));
  if (!payload?.sub) return null;
  const user = await c.env.DB.prepare('SELECT id, email, name, created_at FROM users WHERE id = ?').bind(payload.sub).first();
  return user || null;
}

async function issueUserWithTrial(db, { email, name, passwordHash = '', googleSub = null }, trialDays = 7) {
  const now = Date.now();
  const userId = randomToken('usr_', 12);
  const licenseToken = randomToken('ds_', 20);
  const trialEndsAt = now + trialDays * 86400000;

  await db
    .prepare('INSERT INTO users (id, email, name, password_hash, google_sub, created_at) VALUES (?, ?, ?, ?, ?, ?)')
    .bind(userId, email, name || email.split('@')[0], passwordHash, googleSub, now)
    .run();

  await db
    .prepare(
      `INSERT INTO licenses (token, user_id, plan, status, trial_started_at, trial_ends_at, expires_at, ai_quota_used, ai_quota_limit, updated_at)
       VALUES (?, ?, 'trial', 'active', ?, ?, NULL, 0, 50, ?)`
    )
    .bind(licenseToken, userId, now, trialEndsAt, now)
    .run();

  return {
    user: { id: userId, email, name: name || email.split('@')[0], created_at: now },
    licenseToken,
    trialEndsAt
  };
}

authRoutes.post('/register', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  const name = String(body.name || '').trim().slice(0, 80);

  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return c.json({ ok: false, error: 'Email tidak valid.' }, 400);
  }
  if (password.length < 6) {
    return c.json({ ok: false, error: 'Password minimal 6 karakter.' }, 400);
  }

  const existing = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (existing) {
    return c.json({ ok: false, error: 'Email sudah terdaftar. Silakan login.' }, 409);
  }

  const passwordHash = await hashPassword(password);
  const trialDays = Number(c.env.TRIAL_DAYS || 7);
  const { user, licenseToken } = await issueUserWithTrial(c.env.DB, { email, name, passwordHash }, trialDays);
  const lic = await getLicenseByUserId(c.env.DB, user.id);
  const sessionToken = await signJwt({ sub: user.id, email: user.email }, getJwtSecret(c.env));

  return c.json({
    ok: true,
    sessionToken,
    licenseToken,
    user,
    license: evaluateLicense(lic)
  });
});

authRoutes.post('/login', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');

  if (!email || !password) {
    return c.json({ ok: false, error: 'Email dan password wajib diisi.' }, 400);
  }

  const user = await c.env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first();
  if (!user || !user.password_hash) {
    return c.json({ ok: false, error: 'Email atau password salah.' }, 401);
  }

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) {
    return c.json({ ok: false, error: 'Email atau password salah.' }, 401);
  }

  const lic = await getLicenseByUserId(c.env.DB, user.id);
  const sessionToken = await signJwt({ sub: user.id, email: user.email }, getJwtSecret(c.env));

  return c.json({
    ok: true,
    sessionToken,
    licenseToken: lic?.token || '',
    user: { id: user.id, email: user.email, name: user.name },
    license: evaluateLicense(lic)
  });
});

authRoutes.post('/google', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const idToken = String(body.idToken || body.credential || '').trim();
  if (!idToken) {
    return c.json({ ok: false, error: 'Google credential tidak ditemukan.' }, 400);
  }

  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(idToken)}`);
  if (!res.ok) {
    return c.json({ ok: false, error: 'Token Google tidak valid.' }, 401);
  }
  const info = await res.json();
  if (c.env.GOOGLE_CLIENT_ID && info.aud !== c.env.GOOGLE_CLIENT_ID) {
    return c.json({ ok: false, error: 'Google Client ID tidak cocok.' }, 401);
  }

  const email = String(info.email || '').trim().toLowerCase();
  const googleSub = String(info.sub || '');
  const name = String(info.name || email.split('@')[0]);
  if (!email || !googleSub) {
    return c.json({ ok: false, error: 'Data akun Google tidak lengkap.' }, 400);
  }

  let user = await c.env.DB.prepare('SELECT * FROM users WHERE google_sub = ? OR email = ?').bind(googleSub, email).first();
  if (!user) {
    const trialDays = Number(c.env.TRIAL_DAYS || 7);
    const created = await issueUserWithTrial(c.env.DB, { email, name, googleSub }, trialDays);
    user = created.user;
  } else if (!user.google_sub) {
    await c.env.DB.prepare('UPDATE users SET google_sub = ? WHERE id = ?').bind(googleSub, user.id).run();
  }

  const lic = await getLicenseByUserId(c.env.DB, user.id);
  const sessionToken = await signJwt({ sub: user.id, email: user.email }, getJwtSecret(c.env));

  return c.json({
    ok: true,
    sessionToken,
    licenseToken: lic?.token || '',
    user: { id: user.id, email: user.email, name: user.name },
    license: evaluateLicense(lic)
  });
});

authRoutes.get('/me', async (c) => {
  const user = await getSessionUser(c);
  if (!user) {
    return c.json({ ok: false, error: 'Belum login.' }, 401);
  }
  const lic = await getLicenseByUserId(c.env.DB, user.id);
  const vocabCount = await c.env.DB.prepare('SELECT COUNT(*) as total FROM vocab_cards WHERE user_id = ?').bind(user.id).first();

  return c.json({
    ok: true,
    user,
    licenseToken: lic?.token || '',
    license: evaluateLicense(lic),
    vocabCount: Number(vocabCount?.total || 0),
    googleClientId: c.env.GOOGLE_CLIENT_ID || ''
  });
});

authRoutes.get('/config', (c) => {
  return c.json({
    googleClientId: c.env.GOOGLE_CLIENT_ID || '',
    trialDays: Number(c.env.TRIAL_DAYS || 7),
    prices: {
      idrMonthly: Number(c.env.PRO_PRICE_IDR || 29000),
      idrYearly: Number(c.env.PRO_YEARLY_IDR || 290000),
      usdMonthlyCents: Number(c.env.PRO_PRICE_USD || 299),
      usdYearlyCents: Number(c.env.PRO_YEARLY_USD || 2990)
    }
  });
});
