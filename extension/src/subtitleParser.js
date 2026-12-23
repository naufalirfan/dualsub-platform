/**
 * Universal subtitle parser for Browser Extension:
 * - WebVTT (Disney+, HBO Max, YouTube)
 * - TTML / DFXP XML (Netflix, Prime Video)
 * - YouTube JSON3 timedtext
 * - SRT
 */
(function (root) {
  function parseClock(str) {
    const clean = String(str || '').trim().replace(',', '.');
    if (/^\d+t$/i.test(clean)) {
      return Math.round(Number(clean.slice(0, -1)) / 10000);
    }
    if (/^\d+(\.\d+)?s$/i.test(clean)) {
      return Math.round(Number(clean.slice(0, -1)) * 1000);
    }
    const parts = clean.split(':');
    if (parts.length === 3) {
      return Math.round(((Number(parts[0]) || 0) * 3600 + (Number(parts[1]) || 0) * 60 + (Number(parts[2]) || 0)) * 1000);
    }
    if (parts.length === 2) {
      return Math.round(((Number(parts[0]) || 0) * 60 + (Number(parts[1]) || 0)) * 1000);
    }
    return 0;
  }

  function stripTags(s) {
    return String(s || '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\s+\n/g, '\n')
      .trim();
  }

  function parseJson3(raw) {
    const data = JSON.parse(raw);
    const cues = [];
    for (const ev of data.events || []) {
      if (!Array.isArray(ev.segs)) continue;
      const text = ev.segs.map((s) => s.utf8 || '').join('').trim();
      const start = Number(ev.tStartMs || 0);
      const end = start + Number(ev.dDurationMs || 2500);
      if (text && end > start) cues.push({ start, end, text });
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  function parseTtml(raw) {
    const cues = [];
    const regex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
    let m;
    while ((m = regex.exec(raw)) !== null) {
      const attrs = m[1];
      const beginM = attrs.match(/begin="([^"]+)"/i);
      const endM = attrs.match(/end="([^"]+)"/i);
      const durM = attrs.match(/dur="([^"]+)"/i);
      if (!beginM) continue;
      const start = parseClock(beginM[1]);
      const end = endM ? parseClock(endM[1]) : start + (durM ? parseClock(durM[1]) : 2500);
      const text = stripTags(m[2]);
      if (text && end > start) cues.push({ start, end, text });
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  function parseVttOrSrt(raw) {
    const normalized = String(raw || '').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const blocks = normalized.split(/\n{2,}/);
    const cues = [];
    for (const block of blocks) {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      if (!lines.length || /^(WEBVTT|NOTE|STYLE|REGION)/i.test(lines[0])) continue;
      const tIdx = lines.findIndex((l) => l.includes('-->'));
      if (tIdx === -1) continue;
      const match = lines[tIdx].match(/(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}/);
      if (!match) continue;
      const [sStr, eStr] = match[0].split('-->').map((s) => s.trim());
      const start = parseClock(sStr);
      const end = parseClock(eStr);
      const text = stripTags(lines.slice(tIdx + 1).join('\n'));
      if (text && end > start) cues.push({ start, end, text });
    }
    return cues.sort((a, b) => a.start - b.start);
  }

  function parseAnySubtitle(raw) {
    const text = String(raw || '').trim();
    if (!text) return [];
    if (text.startsWith('{') && text.includes('"events"')) {
      try { return parseJson3(text); } catch { return []; }
    }
    if (text.includes('<tt') || text.includes('<p begin=')) {
      return parseTtml(text);
    }
    return parseVttOrSrt(text);
  }

  root.DualSubParser = { parseAnySubtitle, parseTtml, parseVttOrSrt, parseJson3, parseClock };
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = root.DualSubParser;
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);
