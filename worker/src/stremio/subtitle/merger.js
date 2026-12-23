/**
 * Dual Subtitle Merger with:
 * - Smart FPS & Offset Alignment (auto-corrects 23.976/25 fps drift between tracks)
 * - Delay Mode (shows native translation +delayMs after target language for active learning)
 */

function escapeMinimal(text) {
  return String(text || '').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function styleLine(text, color, useColors) {
  if (!text) return '';
  const safe = escapeMinimal(text);
  if (!useColors || !color) return safe;
  return `<font color="${color}">${safe}</font>`;
}

export function formatDualBlock(primaryText, secondaryText, options = {}) {
  const {
    primaryPosition = 'bottom',
    useColors = true,
    primaryColor = '#FFFFFF',
    secondaryColor = '#FFD700'
  } = options;

  const pStyled = primaryText ? styleLine(primaryText, primaryColor, useColors) : '';
  const sStyled = secondaryText ? styleLine(secondaryText, secondaryColor, useColors) : '';

  if (pStyled && sStyled) {
    return primaryPosition === 'top' ? `${pStyled}\n${sStyled}` : `${sStyled}\n${pStyled}`;
  }
  return pStyled || sStyled;
}

/**
 * Smart linear alignment: detects common 23.976 <-> 25 fps drift or global offset
 * between primary and secondary tracks when both span > 5 minutes.
 */
export function smartAlignTracks(primaryCues, secondaryCues) {
  if (primaryCues.length < 15 || secondaryCues.length < 15) return primaryCues;

  const pSpan = primaryCues[primaryCues.length - 1].start - primaryCues[0].start;
  const sSpan = secondaryCues[secondaryCues.length - 1].start - secondaryCues[0].start;
  if (pSpan < 300000 || sSpan < 300000) return primaryCues;

  const ratio = sSpan / pSpan;
  const commonFpsRatios = [25 / 23.976, 23.976 / 25, 25 / 24, 24 / 25];
  let bestScale = 1;
  for (const cand of commonFpsRatios) {
    if (Math.abs(ratio - cand) < 0.008) {
      bestScale = cand;
      break;
    }
  }

  if (bestScale === 1) return primaryCues;

  const p0 = primaryCues[0].start;
  const s0 = secondaryCues[0].start;
  return primaryCues.map((c) => ({
    ...c,
    start: Math.max(0, Math.round(s0 + (c.start - p0) * bestScale)),
    end: Math.max(0, Math.round(s0 + (c.end - p0) * bestScale))
  }));
}

/**
 * Apply Delay Mode: native (primary) line appears delayMs after the target line starts,
 * encouraging the learner to read/hear the target language first.
 */
function applyDelayMode(cues, delayMs) {
  const safeDelay = Math.min(4000, Math.max(0, Number(delayMs) || 0));
  if (safeDelay <= 0) return cues;
  return cues.map((c) => {
    const duration = c.end - c.start;
    const effectiveDelay = Math.min(safeDelay, Math.floor(duration * 0.6));
    if (effectiveDelay < 150) return c;
    return { ...c, start: c.start + effectiveDelay };
  });
}

export function mergeDualSubtitles(primaryCues, secondaryCues, options = {}) {
  const minSegmentMs = options.minSegmentMs ?? 80;
  const alignedPrimary = options.smartAlign !== false ? smartAlignTracks(primaryCues, secondaryCues) : primaryCues;
  const effectivePrimary = applyDelayMode(alignedPrimary, options.delayMs || 0);

  const points = new Set();
  for (const c of effectivePrimary) {
    points.add(c.start);
    points.add(c.end);
  }
  for (const c of secondaryCues) {
    points.add(c.start);
    points.add(c.end);
  }

  const sortedPoints = Array.from(points).sort((a, b) => a - b);
  if (sortedPoints.length < 2) return [];

  let pIdx = 0;
  let sIdx = 0;
  const merged = [];

  for (let i = 0; i < sortedPoints.length - 1; i++) {
    const segStart = sortedPoints[i];
    const segEnd = sortedPoints[i + 1];
    if (segEnd - segStart < minSegmentMs) continue;
    const mid = (segStart + segEnd) / 2;

    while (pIdx < effectivePrimary.length && effectivePrimary[pIdx].end <= segStart) pIdx++;
    while (sIdx < secondaryCues.length && secondaryCues[sIdx].end <= segStart) sIdx++;

    const activeP = [];
    for (let j = pIdx; j < effectivePrimary.length && effectivePrimary[j].start < segEnd; j++) {
      if (effectivePrimary[j].start <= mid && effectivePrimary[j].end >= mid) {
        activeP.push(effectivePrimary[j].text);
      }
    }

    const activeS = [];
    for (let j = sIdx; j < secondaryCues.length && secondaryCues[j].start < segEnd; j++) {
      if (secondaryCues[j].start <= mid && secondaryCues[j].end >= mid) {
        activeS.push(secondaryCues[j].text);
      }
    }

    const pText = [...new Set(activeP)].join('\n').trim();
    const sText = [...new Set(activeS)].join('\n').trim();
    if (!pText && !sText) continue;

    const combined = formatDualBlock(pText, sText, options);
    const prev = merged[merged.length - 1];
    if (prev && prev.primary === pText && prev.secondary === sText && Math.abs(segStart - prev.end) <= 120) {
      prev.end = segEnd;
    } else {
      merged.push({ start: segStart, end: segEnd, primary: pText, secondary: sText, text: combined });
    }
  }

  return merged;
}

export function pairTranslatedSubtitles(sourceCues, translatedTexts, options = {}) {
  const delayMs = Math.min(4000, Math.max(0, Number(options.delayMs) || 0));
  const result = [];

  for (let i = 0; i < sourceCues.length; i++) {
    const cue = sourceCues[i];
    const translated = (translatedTexts[i] || '').trim() || cue.text;
    const duration = cue.end - cue.start;
    const effectiveDelay = delayMs > 0 ? Math.min(delayMs, Math.floor(duration * 0.6)) : 0;

    if (effectiveDelay >= 150) {
      result.push({
        start: cue.start,
        end: cue.start + effectiveDelay,
        primary: '',
        secondary: cue.text,
        text: formatDualBlock('', cue.text, options)
      });
      result.push({
        start: cue.start + effectiveDelay,
        end: cue.end,
        primary: translated,
        secondary: cue.text,
        text: formatDualBlock(translated, cue.text, options)
      });
    } else {
      result.push({
        start: cue.start,
        end: cue.end,
        primary: translated,
        secondary: cue.text,
        text: formatDualBlock(translated, cue.text, options)
      });
    }
  }

  return result;
}
