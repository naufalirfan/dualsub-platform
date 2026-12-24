import { decodeJsonBase64Url, encodeJsonBase64Url, timingSafeEqualStr } from '../lib/crypto.js';
import { evaluateLicense, getLicenseByToken } from '../lib/licenses.js';
import { getLanguage } from './languages.js';

export function getDefaultConfig(env = {}) {
  return {
    primaryLang: env.DEFAULT_PRIMARY_LANG || 'id',
    secondaryLang: env.DEFAULT_SECONDARY_LANG || 'en',
    format: env.DEFAULT_FORMAT || 'ass',
    primaryPosition: 'bottom',
    fontSize: 'medium',
    useColors: true,
    primaryColor: '#FFFFFF',
    secondaryColor: '#FFD700',
    delayMs: 0,
    smartAlign: true,
    useOsV3Fallback: true,
    geminiMode: 'fallback',
    aiProvider: env.DEFAULT_AI_PROVIDER || 'auto',
    geminiModel: env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    groqModel: env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    licenseToken: '',
    ownerKey: '',
    osApiKey: '',
    osUsername: '',
    osPassword: '',
    subdlApiKey: '',
    wyzieApiKey: '',
    subsourceApiKey: '',
    geminiApiKey: '',
    groqApiKey: ''
  };
}

export function encodeConfig(configObj) {
  const clean = {};
  for (const [k, v] of Object.entries(configObj || {})) {
    if (v !== undefined && v !== null && v !== '') clean[k] = v;
  }
  return encodeJsonBase64Url(clean);
}

export function decodeRawConfig(encoded) {
  if (!encoded || encoded === 'default') return {};
  try {
    const parsed = decodeJsonBase64Url(encoded);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export async function resolveEffectiveConfig(encoded, env = {}) {
  const userCfg = decodeRawConfig(encoded);
  const defaults = getDefaultConfig(env);

  const isOwner = Boolean(env.OWNER_SECRET && userCfg.ownerKey && timingSafeEqualStr(userCfg.ownerKey, env.OWNER_SECRET));

  let licenseInfo = evaluateLicense(null);
  if (userCfg.licenseToken && env.DB) {
    const licRow = await getLicenseByToken(env.DB, userCfg.licenseToken);
    licenseInfo = evaluateLicense(licRow);
  }

  const allowServerKeys = isOwner || licenseInfo.isProActive;

  const merged = {
    ...defaults,
    ...userCfg,
    isOwner,
    plan: isOwner ? 'pro' : licenseInfo.plan,
    isProActive: allowServerKeys,
    licenseInfo,
    osApiKey: userCfg.osApiKey || (allowServerKeys ? env.OPENSUBTITLES_API_KEY || '' : ''),
    osUsername: userCfg.osUsername || (allowServerKeys ? env.OPENSUBTITLES_USERNAME || '' : ''),
    osPassword: userCfg.osPassword || (allowServerKeys ? env.OPENSUBTITLES_PASSWORD || '' : ''),
    subdlApiKey: userCfg.subdlApiKey || (allowServerKeys ? env.SUBDL_API_KEY || '' : ''),
    wyzieApiKey: userCfg.wyzieApiKey || (allowServerKeys ? env.WYZIE_API_KEY || '' : ''),
    subsourceApiKey: userCfg.subsourceApiKey || (allowServerKeys ? env.SUBSOURCE_API_KEY || '' : ''),
    geminiApiKey: userCfg.geminiApiKey || (allowServerKeys ? env.GEMINI_API_KEY || '' : ''),
    groqApiKey: userCfg.groqApiKey || (allowServerKeys ? env.GROQ_API_KEY || '' : ''),
    geminiModel: userCfg.geminiModel || env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    groqModel: userCfg.groqModel || env.GROQ_MODEL || 'llama-3.3-70b-versatile'
  };

  merged.primaryLang = getLanguage(merged.primaryLang).code2;
  merged.secondaryLang = getLanguage(merged.secondaryLang).code2;
  merged.format = ['ass', 'vtt', 'srt'].includes(merged.format) ? merged.format : 'ass';
  merged.primaryPosition = merged.primaryPosition === 'top' ? 'top' : 'bottom';
  merged.fontSize = ['small', 'medium', 'large'].includes(merged.fontSize) ? merged.fontSize : 'medium';
  merged.delayMs = Math.min(4000, Math.max(0, Number(merged.delayMs) || 0));
  merged.smartAlign = merged.smartAlign !== false && merged.smartAlign !== 'false';
  merged.useColors = merged.useColors !== false && merged.useColors !== 'false';
  merged.useOsV3Fallback = merged.useOsV3Fallback !== false && merged.useOsV3Fallback !== 'false';
  if (!['fallback', 'always', 'off'].includes(merged.geminiMode)) merged.geminiMode = 'fallback';
  if (!['auto', 'gemini', 'groq'].includes(merged.aiProvider)) merged.aiProvider = 'auto';

  return merged;
}
