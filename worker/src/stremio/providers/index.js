import { unzipSync, strFromU8 } from 'fflate';
import { getLanguage } from '../languages.js';

const OSV3_BASE = 'https://opensubtitles-v3.strem.io';
const SUBDL_API = 'https://api.subdl.com/api/v1/subtitles';
const SUBDL_DL = 'https://dl.subdl.com';
const WYZIE_API = 'https://sub.wyzie.ru/search';

export function parseStremioId(rawId) {
  const parts = String(rawId || '').split(':');
  const imdbId = parts[0] || '';
  const season = parts.length >= 3 ? Number(parts[1]) : undefined;
  const episode = parts.length >= 3 ? Number(parts[2]) : undefined;
  return {
    imdbId,
    season: Number.isFinite(season) ? season : undefined,
    episode: Number.isFinite(episode) ? episode : undefined
  };
}

async function fetchWithTimeout(url, options = {}, timeoutMs = 10000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function searchOpenSubtitlesV3({ type, stremioId, languages }) {
  const targetSet = new Set(languages.map((l) => getLanguage(l).code2));
  try {
    const res = await fetchWithTimeout(
      `${OSV3_BASE}/subtitles/${encodeURIComponent(type)}/${encodeURIComponent(stremioId)}.json`,
      { headers: { Accept: 'application/json' } }
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (!Array.isArray(data?.subtitles)) return [];
    const out = [];
    for (const sub of data.subtitles) {
      if (!sub?.url || !sub?.lang) continue;
      const lang = getLanguage(sub.lang).code2;
      if (!targetSet.has(lang)) continue;
      out.push({ provider: 'osv3', url: sub.url, lang, downloads: 100 - Math.min(out.length, 99), hearingImpaired: false });
    }
    return out;
  } catch {
    return [];
  }
}

async function searchSubDL({ imdbId, season, episode, languages, config }) {
  if (!config.subdlApiKey || !imdbId) return [];
  const params = new URLSearchParams({
    api_key: config.subdlApiKey,
    imdb_id: imdbId,
    languages: [...new Set(languages.map((l) => getLanguage(l).subdl))].join(','),
    subs_per_page: '12',
    type: season !== undefined && episode !== undefined ? 'tv' : 'movie'
  });
  if (season !== undefined && episode !== undefined) {
    params.set('season_number', String(season));
    params.set('episode_number', String(episode));
  }
  try {
    const res = await fetchWithTimeout(`${SUBDL_API}?${params.toString()}`, { headers: { Accept: 'application/json' } });
    if (!res.ok) return [];
    const data = await res.json();
    if (!data?.status || !Array.isArray(data.subtitles)) return [];
    return data.subtitles
      .filter((item) => item?.url)
      .map((item) => ({
        provider: 'subdl',
        url: item.url.startsWith('http') ? item.url : `${SUBDL_DL}${item.url}`,
        lang: getLanguage(item.lang || item.language).code2,
        downloads: Number(item.downloads || 50),
        hearingImpaired: Boolean(item.hi)
      }));
  } catch {
    return [];
  }
}

async function searchWyzie({ imdbId, season, episode, languages, config }) {
  if (!imdbId) return [];
  const out = [];
  for (const langCode of [...new Set(languages)]) {
    const params = new URLSearchParams({ id: imdbId, language: getLanguage(langCode).code2 });
    if (season !== undefined && episode !== undefined) {
      params.set('season', String(season));
      params.set('episode', String(episode));
    }
    if (config.wyzieApiKey) params.set('key', config.wyzieApiKey);
    try {
      const res = await fetchWithTimeout(`${WYZIE_API}?${params.toString()}`, { headers: { Accept: 'application/json' } }, 8000);
      if (!res.ok) continue;
      const list = await res.json();
      if (!Array.isArray(list)) continue;
      for (const item of list.slice(0, 6)) {
        if (!item?.url) continue;
        out.push({
          provider: 'wyzie',
          url: item.url,
          lang: getLanguage(langCode).code2,
          downloads: Number(item.downloads || 40),
          hearingImpaired: Boolean(item.isHearingImpaired)
        });
      }
    } catch {
      // ignore single language failure
    }
  }
  return out;
}

function rankSubtitles(list) {
  const weights = { subdl: 30, wyzie: 26, osv3: 15 };
  return [...list].sort((a, b) => {
    const sa = (weights[a.provider] || 10) + (a.hearingImpaired ? -5 : 5) + Math.log10((a.downloads || 0) + 1) * 10;
    const sb = (weights[b.provider] || 10) + (b.hearingImpaired ? -5 : 5) + Math.log10((b.downloads || 0) + 1) * 10;
    return sb - sa;
  });
}

export async function searchAllProviders({ type, stremioId, config }) {
  const { imdbId, season, episode } = parseStremioId(stremioId);
  const languages = [...new Set([config.primaryLang, config.secondaryLang])];

  const tasks = [];
  if (config.subdlApiKey) tasks.push(searchSubDL({ imdbId, season, episode, languages, config }));
  tasks.push(searchWyzie({ imdbId, season, episode, languages, config }));
  if (config.useOsV3Fallback) tasks.push(searchOpenSubtitlesV3({ type, stremioId, languages }));

  const settled = await Promise.allSettled(tasks);
  const combined = [];
  for (const r of settled) {
    if (r.status === 'fulfilled' && Array.isArray(r.value)) combined.push(...r.value);
  }

  return {
    primary: rankSubtitles(combined.filter((s) => s.lang === config.primaryLang)),
    secondary: rankSubtitles(combined.filter((s) => s.lang === config.secondaryLang))
  };
}

/**
 * Download subtitle text; uses pure-JS fflate for ZIP extraction (safe for Workers 10ms CPU limit)
 */
export async function fetchSubtitleText(source) {
  if (!source?.url) throw new Error('Missing subtitle source URL');
  const res = await fetchWithTimeout(source.url, {}, 12000);
  if (!res.ok) throw new Error(`Subtitle download failed (HTTP ${res.status})`);
  const bytes = new Uint8Array(await res.arrayBuffer());

  // Check ZIP magic bytes PK\x03\x04
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) {
    const files = unzipSync(bytes);
    const subEntries = Object.entries(files).filter(([name]) => /\.(srt|vtt|ass|ssa)$/i.test(name));
    if (subEntries.length === 0) throw new Error('No subtitle file found inside ZIP');
    subEntries.sort((a, b) => {
      const scoreA = /\.srt$/i.test(a[0]) ? 2 : /\.vtt$/i.test(a[0]) ? 1 : 0;
      const scoreB = /\.srt$/i.test(b[0]) ? 2 : /\.vtt$/i.test(b[0]) ? 1 : 0;
      return scoreB - scoreA || b[1].length - a[1].length;
    });
    return strFromU8(subEntries[0][1]);
  }

  return new TextDecoder('utf-8').decode(bytes);
}
