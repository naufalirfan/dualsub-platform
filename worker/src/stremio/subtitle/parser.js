/**
 * Workers-native subtitle parser (SRT, WebVTT, ASS/SSA) & serializer (ASS / VTT / SRT)
 */

export function parseTimestamp(str) {
  const clean = String(str || '').trim().replace(',', '.');
  const parts = clean.split(':');
  if (parts.length === 3) {
    return Math.round(((Number(parts[0]) || 0) * 3600 + (Number(parts[1]) || 0) * 60 + (Number(parts[2]) || 0)) * 1000);
  }
  if (parts.length === 2) {
    return Math.round(((Number(parts[0]) || 0) * 60 + (Number(parts[1]) || 0)) * 1000);
  }
  return 0;
}

export function formatSrtTime(ms) {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3600000);
  const m = Math.floor((safe % 3600000) / 60000);
  const s = Math.floor((safe % 60000) / 1000);
  const millis = safe % 1000;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')},${String(millis).padStart(3, '0')}`;
}

export function formatVttTime(ms) {
  return formatSrtTime(ms).replace(',', '.');
}

export function formatAssTime(ms) {
  const safe = Math.max(0, Math.round(ms));
  const h = Math.floor(safe / 3600000);
  const m = Math.floor((safe % 3600000) / 60000);
  const s = Math.floor((safe % 60000) / 1000);
  const cs = Math.floor((safe % 1000) / 10);
  return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(cs).padStart(2, '0')}`;
}

export function hexToAssStyleColor(hex, fallback = '&H00FFFFFF') {
  const m = String(hex || '').trim().match(/^#?([0-9a-fA-F]{6})$/);
  if (!m) return fallback;
  const rgb = m[1].toUpperCase();
  return `&H00${rgb.slice(4, 6)}${rgb.slice(2, 4)}${rgb.slice(0, 2)}`;
}

export function cleanSubtitleText(raw) {
  return String(raw || '')
    .replace(/^\uFEFF/, '')
    .replace(/\{\\[^}]*\}/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/\\N/g, '\n')
    .replace(/\\n/g, '\n')
    .replace(/\r/g, '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .trim();
}

function parseAss(content) {
  const lines = content.replace(/\r/g, '').split('\n');
  const cues = [];
  for (const line of lines) {
    if (!line.startsWith('Dialogue:')) continue;
    const parts = line.slice('Dialogue:'.length).trim().split(',');
    if (parts.length < 10) continue;
    const start = parseTimestamp(parts[1]);
    const end = parseTimestamp(parts[2]);
    const text = cleanSubtitleText(parts.slice(9).join(','));
    if (text && end > start) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

export function parseSubtitle(rawContent) {
  const content = String(rawContent || '').replace(/^\uFEFF/, '').trim();
  if (!content) return [];
  if (/^\[Script Info\]/im.test(content) || /^Dialogue:/m.test(content)) {
    return parseAss(content);
  }
  const normalized = content.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const blocks = normalized.split(/\n{2,}/);
  const cues = [];
  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
    if (lines.length === 0 || /^(WEBVTT|NOTE|STYLE|REGION)/i.test(lines[0])) continue;
    const timeIdx = lines.findIndex((l) => l.includes('-->'));
    if (timeIdx === -1) continue;
    const match = lines[timeIdx].match(
      /(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}\s*-->\s*(\d{1,2}:)?\d{1,2}:\d{2}[.,]\d{1,3}/
    );
    if (!match) continue;
    const [startStr, endStr] = match[0].split('-->').map((s) => s.trim());
    const start = parseTimestamp(startStr);
    const end = parseTimestamp(endStr);
    const text = cleanSubtitleText(lines.slice(timeIdx + 1).join('\n'));
    if (text && end > start) cues.push({ start, end, text });
  }
  return cues.sort((a, b) => a.start - b.start);
}

function escapeHtml(text) {
  return String(text || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function escapeAss(text) {
  return String(text || '').replace(/\{/g, '(').replace(/\}/g, ')').replace(/\r/g, '').replace(/\n/g, '\\N');
}

export function serializeSubtitle(cues, format = 'ass', styleOptions = {}) {
  const {
    primaryPosition = 'bottom',
    fontSize = 'medium',
    swapEmphasis = false,
    useColors = true,
    primaryColor = '#FFFFFF',
    secondaryColor = '#FFD700'
  } = styleOptions;

  if (format === 'ass') {
    const sizePresets = {
      small: { p: 46, s: 40, outline: 2.0, marginV: 54 },
      medium: { p: 56, s: 48, outline: 2.4, marginV: 62 },
      large: { p: 70, s: 62, outline: 2.8, marginV: 72 }
    };
    const sz = sizePresets[fontSize] || sizePresets.medium;
    const pSize = swapEmphasis ? sz.s : sz.p;
    const sSize = swapEmphasis ? sz.p : sz.s;

    const pStyleColor = useColors
      ? hexToAssStyleColor(swapEmphasis ? secondaryColor : primaryColor, '&H00FFFFFF')
      : '&H00FFFFFF';
    const sStyleColor = useColors
      ? hexToAssStyleColor(swapEmphasis ? primaryColor : secondaryColor, '&H0000D7FF')
      : '&H00FFFFFF';
    const pInline = `${pStyleColor}&`;
    const sInline = `${sStyleColor}&`;

    const header = [
      '[Script Info]',
      'Title: DualSub Platform',
      'ScriptType: v4.00+',
      'WrapStyle: 0',
      'ScaledBorderAndShadow: yes',
      'PlayResX: 1920',
      'PlayResY: 1080',
      '',
      '[V4+ Styles]',
      'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
      `Style: Primary,Arial,${pSize},${pStyleColor},&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,${sz.outline},1.0,2,60,60,${sz.marginV},1`,
      `Style: Secondary,Arial,${sSize},${sStyleColor},&H000000FF,&H00000000,&H80000000,-1,0,0,0,100,100,0,0,1,${sz.outline},1.0,2,60,60,${sz.marginV},1`,
      '',
      '[Events]',
      'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text'
    ];

    for (const c of cues) {
      const start = formatAssTime(c.start);
      const end = formatAssTime(c.end);
      if (c.primary !== undefined || c.secondary !== undefined) {
        const pPart = c.primary
          ? useColors
            ? `{\\1c${pInline}\\fs${pSize}}${escapeAss(c.primary)}`
            : `{\\fs${pSize}}${escapeAss(c.primary)}`
          : '';
        const sPart = c.secondary
          ? useColors
            ? `{\\1c${sInline}\\fs${sSize}}${escapeAss(c.secondary)}`
            : `{\\fs${sSize}}${escapeAss(c.secondary)}`
          : '';
        if (pPart && sPart) {
          const combined = primaryPosition === 'top' ? `${pPart}\\N${sPart}` : `${sPart}\\N${pPart}`;
          header.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,${combined}`);
        } else if (pPart) {
          header.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,${pPart}`);
        } else if (sPart) {
          header.push(`Dialogue: 0,${start},${end},Secondary,,0,0,0,,${sPart}`);
        }
      } else {
        header.push(`Dialogue: 0,${start},${end},Primary,,0,0,0,,${escapeAss(c.text)}`);
      }
    }
    return '\uFEFF' + header.join('\r\n') + '\r\n';
  }

  if (format === 'vtt') {
    const out = ['WEBVTT', ''];
    if (useColors) {
      out.push('STYLE');
      out.push(`::cue(.p) { color: ${primaryColor}; }`);
      out.push(`::cue(.s) { color: ${secondaryColor}; }`);
      out.push('');
    }
    for (const c of cues) {
      let body = c.text;
      if (c.primary !== undefined || c.secondary !== undefined) {
        const pPart = c.primary ? (useColors ? `<c.p>${escapeHtml(c.primary)}</c>` : escapeHtml(c.primary)) : '';
        const sPart = c.secondary ? (useColors ? `<c.s>${escapeHtml(c.secondary)}</c>` : escapeHtml(c.secondary)) : '';
        body = pPart && sPart ? (primaryPosition === 'top' ? `${pPart}\n${sPart}` : `${sPart}\n${pPart}`) : pPart || sPart;
      }
      out.push(`${formatVttTime(c.start)} --> ${formatVttTime(c.end)}`);
      out.push(body);
      out.push('');
    }
    return out.join('\n');
  }

  const out = [];
  for (let i = 0; i < cues.length; i++) {
    out.push(String(i + 1));
    out.push(`${formatSrtTime(cues[i].start)} --> ${formatSrtTime(cues[i].end)}`);
    out.push(cues[i].text);
    out.push('');
  }
  return '\uFEFF' + out.join('\r\n');
}
