import { Hono } from 'hono';
import { decodeJsonBase64Url, encodeJsonBase64Url } from '../lib/crypto.js';
import { incrementAiQuota } from '../lib/licenses.js';
import { resolveEffectiveConfig } from '../stremio/config.js';
import { getLanguage } from '../stremio/languages.js';
import { fetchSubtitleText, searchAllProviders } from '../stremio/providers/index.js';
import { mergeDualSubtitles, pairTranslatedSubtitles } from '../stremio/subtitle/merger.js';
import { parseSubtitle, serializeSubtitle } from '../stremio/subtitle/parser.js';
import { translateLinesSmart } from '../stremio/translator/index.js';

export const stremioRoutes = new Hono();

function getBaseUrl(c) {
  const u = new URL(c.req.url);
  return `${u.protocol}//${u.host}`;
}

function buildManifest(config, baseUrl) {
  const pLang = getLanguage(config.primaryLang);
  const sLang = getLanguage(config.secondaryLang);
  const planBadge = config.isProActive ? 'Pro AI' : 'Free BYOK';

  return {
    id: 'id.my.naufalputra.dualsub',
    version: '2.0.0',
    name: `DualSub Pro (${planBadge})`,
    logo: `${baseUrl}/logo.svg`,
    description:
      `Dual Subtitle (${pLang.name} + ${sLang.name}) dengan Delay Mode, Smart FPS Alignment & Scene-Aware AI Translation. ` +
      `Terintegrasi dengan Ekstensi Chrome/Firefox (Netflix, Disney+, Prime Video, HBO Max, YouTube) di dualsub.naufalputra.my.id.`,
    resources: ['subtitles'],
    types: ['movie', 'series', 'anime'],
    catalogs: [],
    idPrefixes: ['tt'],
    behaviorHints: {
      configurable: true,
      configurationRequired: false
    },
    stremioAddonsConfig: {
      issuer: 'https://stremio-addons.net',
      signature: 'eyJhbGciOiJkaXIiLCJlbmMiOiJBMTI4Q0JDLUhTMjU2In0..40bP7wjpLVt9hQ0eNIDYyg.O9uIijRrO_mWw44uT_q0VgnFE0WeZr90374wAxbP2OG6M-UexGR8ZmesrIWy0JnWztiaqxmG-sJDCQsMxerkt8yS6sucNgHEEGnHvQDDy63kEFmGk0bpzxw8SZrAZ193.ayn73u-aDQM10FKCSmkYNg'
    }
  };
}

stremioRoutes.get('/manifest.json', async (c) => {
  const config = await resolveEffectiveConfig('default', c.env);
  c.header('Cache-Control', 'no-cache, no-store, must-revalidate');
  return c.json(buildManifest(config, getBaseUrl(c)));
});

stremioRoutes.get('/:config/manifest.json', async (c) => {
  const config = await resolveEffectiveConfig(c.req.param('config'), c.env);
  c.header('Cache-Control', 'no-cache, no-store, must-revalidate');
  return c.json(buildManifest(config, getBaseUrl(c)));
});

async function handleSubtitles(c) {
  try {
    const configToken = c.req.param('config') || 'default';
    const type = c.req.param('type');
    const rawId = String(c.req.param('id') || '').replace(/\.json$/i, '');
    if (!rawId || !rawId.startsWith('tt')) return c.json({ subtitles: [] });

    const config = await resolveEffectiveConfig(configToken, c.env);
    const { primary, secondary } = await searchAllProviders({ type, stremioId: rawId, config });

    const pLang = getLanguage(config.primaryLang);
    const sLang = getLanguage(config.secondaryLang);
    const baseUrl = getBaseUrl(c);
    const ext = ['ass', 'vtt', 'srt'].includes(config.format) ? config.format : 'ass';
    const subtitles = [];
    const dualLabel = `${pLang.name}+${sLang.name}`;

    const pushBuckets = (baseId, url) => {
      subtitles.push({ id: `${baseId}-dual`, lang: dualLabel, url: `${url}?b=dual` });
      subtitles.push({ id: `${baseId}-${pLang.code2}`, lang: pLang.code3, url: `${url}?b=${pLang.code3}` });
      if (sLang.code3 !== pLang.code3) {
        subtitles.push({ id: `${baseId}-${sLang.code2}`, lang: sLang.code3, url: `${url}?b=${sLang.code3}` });
      }
    };

    if (primary.length > 0 && secondary.length > 0) {
      let count = 0;
      for (const p of primary.slice(0, 3)) {
        for (const s of secondary.slice(0, 2)) {
          if (count >= 4) break;
          count++;
          const payload = encodeJsonBase64Url({
            v: 2,
            m: 'merge',
            p: { provider: p.provider, url: p.url, lang: p.lang },
            s: { provider: s.provider, url: s.url, lang: s.lang }
          });
          const url = `${baseUrl}/${encodeURIComponent(configToken)}/sub/${payload}.${ext}`;
          pushBuckets(`ds-${pLang.code2}-${sLang.code2}-${count}`, url);
        }
        if (count >= 4) break;
      }
    }

    const hasAiKey = Boolean(config.geminiApiKey || config.groqApiKey);
    if (hasAiKey && config.geminiMode !== 'off' && secondary.length > 0 && (config.geminiMode === 'always' || primary.length === 0)) {
      secondary.slice(0, 2).forEach((s, idx) => {
        const payload = encodeJsonBase64Url({
          v: 2,
          m: 'ai',
          s: { provider: s.provider, url: s.url, lang: s.lang }
        });
        const url = `${baseUrl}/${encodeURIComponent(configToken)}/sub/${payload}.${ext}`;
        pushBuckets(`ds-ai-${pLang.code2}-${sLang.code2}-${idx + 1}`, url);
      });
    }

    c.header('Cache-Control', 'public, max-age=300, s-maxage=900');
    return c.json({ subtitles });
  } catch (err) {
    console.error('[stremio-subtitles]', err);
    return c.json({ subtitles: [] });
  }
}

stremioRoutes.get('/subtitles/:type/:id', handleSubtitles);
stremioRoutes.get('/subtitles/:type/:id/:extra', handleSubtitles);
stremioRoutes.get('/:config/subtitles/:type/:id', handleSubtitles);
stremioRoutes.get('/:config/subtitles/:type/:id/:extra', handleSubtitles);

stremioRoutes.get('/:config/sub/:file', async (c) => {
  try {
    const file = String(c.req.param('file') || '');
    const dotIdx = file.lastIndexOf('.');
    const payloadToken = dotIdx > 0 ? file.slice(0, dotIdx) : file;
    const ext = dotIdx > 0 && ['ass', 'vtt', 'srt'].includes(file.slice(dotIdx + 1)) ? file.slice(dotIdx + 1) : 'ass';

    const config = await resolveEffectiveConfig(c.req.param('config'), c.env);
    const payload = decodeJsonBase64Url(payloadToken);
    const bucket = String(c.req.query('b') || 'dual').toLowerCase();
    const pLang = getLanguage(config.primaryLang);
    const sLang = getLanguage(config.secondaryLang);

    let effectivePrimaryPosition = config.primaryPosition;
    let swapEmphasis = false;
    if (bucket === pLang.code3) {
      effectivePrimaryPosition = 'top';
    } else if (bucket === sLang.code3 && sLang.code3 !== pLang.code3) {
      effectivePrimaryPosition = 'bottom';
      swapEmphasis = true;
    }

    const styleOptions = {
      primaryPosition: effectivePrimaryPosition,
      fontSize: config.fontSize,
      swapEmphasis,
      useColors: config.useColors,
      primaryColor: config.primaryColor,
      secondaryColor: config.secondaryColor,
      delayMs: config.delayMs,
      smartAlign: config.smartAlign
    };

    let finalCues = [];
    if (payload.m === 'merge') {
      const [pRaw, sRaw] = await Promise.all([fetchSubtitleText(payload.p), fetchSubtitleText(payload.s)]);
      finalCues = mergeDualSubtitles(parseSubtitle(pRaw), parseSubtitle(sRaw), styleOptions);
    } else if (payload.m === 'ai') {
      const sRaw = await fetchSubtitleText(payload.s);
      const sCues = parseSubtitle(sRaw);
      const { translated, cached } = await translateLinesSmart({
        lines: sCues.map((x) => x.text),
        sourceLang: config.secondaryLang,
        targetLang: config.primaryLang,
        config,
        db: c.env.DB
      });
      if (!cached && config.licenseToken) {
        await incrementAiQuota(c.env.DB, config.licenseToken, 1);
      }
      finalCues = pairTranslatedSubtitles(sCues, translated, styleOptions);
    } else {
      return c.text('Invalid payload mode', 400);
    }

    const output = serializeSubtitle(finalCues, ext, styleOptions);
    const contentType =
      ext === 'ass' ? 'text/x-ssa; charset=utf-8' : ext === 'vtt' ? 'text/vtt; charset=utf-8' : 'application/x-subrip; charset=utf-8';

    return new Response(output, {
      status: 200,
      headers: {
        'Content-Type': contentType,
        'Cache-Control': 'public, max-age=3600, s-maxage=86400'
      }
    });
  } catch (err) {
    return c.text(`Failed to generate dual subtitle: ${err.message}`, 500);
  }
});
