/**
 * License & 7-Day Trial entitlement evaluator (D1-backed)
 * 2-Tier Freemium:
 *   - Free: Stremio BYOK (OpenSubtitles v3 + user's own API keys)
 *   - Pro (with 7-Day Free Trial): Server AI Translation + Chrome/Firefox Extension + Vocab Deck
 */

export function evaluateLicense(lic, nowMs = Date.now()) {
  if (!lic) {
    return {
      valid: false,
      plan: 'free',
      isProActive: false,
      isTrial: false,
      daysLeft: 0,
      aiQuotaUsed: 0,
      aiQuotaLimit: 0,
      reason: 'no_license'
    };
  }

  const isProPaid = lic.plan === 'pro' && lic.status === 'active' && (!lic.expires_at || lic.expires_at > nowMs);
  const isTrialActive = lic.plan === 'trial' && lic.status === 'active' && lic.trial_ends_at && lic.trial_ends_at > nowMs;

  if (isProPaid) {
    const daysLeft = lic.expires_at ? Math.max(0, Math.ceil((lic.expires_at - nowMs) / 86400000)) : 999;
    return {
      valid: true,
      plan: 'pro',
      isProActive: true,
      isTrial: false,
      daysLeft,
      expiresAt: lic.expires_at,
      aiQuotaUsed: Number(lic.ai_quota_used || 0),
      aiQuotaLimit: Number(lic.ai_quota_limit || 150),
      reason: 'pro_active'
    };
  }

  if (isTrialActive) {
    const daysLeft = Math.max(1, Math.ceil((lic.trial_ends_at - nowMs) / 86400000));
    return {
      valid: true,
      plan: 'trial',
      isProActive: true,
      isTrial: true,
      daysLeft,
      expiresAt: lic.trial_ends_at,
      aiQuotaUsed: Number(lic.ai_quota_used || 0),
      aiQuotaLimit: Number(lic.ai_quota_limit || 50),
      reason: 'trial_active'
    };
  }

  return {
    valid: true,
    plan: 'free',
    isProActive: false,
    isTrial: false,
    daysLeft: 0,
    expiresAt: lic.expires_at || lic.trial_ends_at || null,
    aiQuotaUsed: Number(lic.ai_quota_used || 0),
    aiQuotaLimit: 0,
    reason: 'expired'
  };
}

export async function getLicenseByToken(db, token) {
  if (!db || !token) return null;
  return await db
    .prepare(
      `SELECT l.*, u.email, u.name
       FROM licenses l
       JOIN users u ON u.id = l.user_id
       WHERE l.token = ?`
    )
    .bind(String(token).trim())
    .first();
}

export async function getLicenseByUserId(db, userId) {
  if (!db || !userId) return null;
  return await db
    .prepare(`SELECT * FROM licenses WHERE user_id = ?`)
    .bind(userId)
    .first();
}

export async function incrementAiQuota(db, token, amount = 1) {
  if (!db || !token) return;
  await db
    .prepare(`UPDATE licenses SET ai_quota_used = ai_quota_used + ?, updated_at = ? WHERE token = ?`)
    .bind(amount, Date.now(), token)
    .run();
}

export async function activateProPlan(db, userId, days = 30) {
  const now = Date.now();
  const existing = await getLicenseByUserId(db, userId);
  const baseTime = existing?.expires_at && existing.expires_at > now ? existing.expires_at : now;
  const newExpires = baseTime + days * 86400000;
  await db
    .prepare(
      `UPDATE licenses
       SET plan = 'pro', status = 'active', expires_at = ?, ai_quota_limit = 150, ai_quota_used = 0, updated_at = ?
       WHERE user_id = ?`
    )
    .bind(newExpires, now, userId)
    .run();
  return newExpires;
}
