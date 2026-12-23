/**
 * DualSub Pro Content Script
 * Platforms: Netflix, Disney+, Prime Video, HBO Max / Max, YouTube
 * Features: Dual Subtitle Overlay, Delay Mode, Sync Offset, AI Translate Fallback,
 *           Auto-Pause per sentence, Clickable Word Dictionary & 1-Click Vocab Save.
 */
(function () {
  const api = globalThis.browser || globalThis.chrome;
  if (!api || !globalThis.DualSubParser) return;

  function detectPlatform() {
    const h = location.hostname.toLowerCase();
    if (h.includes('netflix.com')) return 'netflix';
    if (h.includes('disneyplus.com')) return 'disneyplus';
    if (h.includes('primevideo.com') || h.includes('amazon.com')) return 'primevideo';
    if (h.includes('max.com') || h.includes('hbomax.com')) return 'hbomax';
    if (h.includes('youtube.com')) return 'youtube';
    return 'web';
  }

  const PLATFORM = detectPlatform();
  let settings = {
    enabled: true,
    licenseToken: '',
    primaryLang: 'id',
    secondaryLang: 'en',
    fontSize: 24,
    primaryColor: '#FFFFFF',
    secondaryColor: '#F0C94A',
    delayMs: 0,
    syncOffsetMs: 0,
    autoPause: false
  };

  let cues = []; // [{ start, end, target, native }]
  let lastCueIdx = -1;
  let autoPausedIdx = -1;
  let translatingInFlight = false;
  let overlayEl = null;
  let popoverEl = null;

  // 1. Inject page-context network hook
  function injectHook() {
    const script = document.createElement('script');
    script.src = api.runtime.getURL('src/injectedHook.js');
    script.onload = () => script.remove();
    (document.head || document.documentElement).appendChild(script);
  }
  injectHook();

  // 2. Load settings
  function loadSettings() {
    api.runtime.sendMessage({ type: 'GET_SETTINGS' }, (res) => {
      if (res?.ok && res.settings) settings = { ...settings, ...res.settings };
    });
  }
  loadSettings();

  api.storage.onChanged.addListener(() => loadSettings());

  // 3. Receive intercepted subtitle tracks
  window.addEventListener('message', async (ev) => {
    if (ev.source !== window || ev.data?.source !== 'DUALSUB_TRACK') return;
    const parsed = globalThis.DualSubParser.parseAnySubtitle(ev.data.body);
    if (!parsed || parsed.length < 2) return;

    cues = parsed.map((c) => ({ start: c.start, end: c.end, target: c.text, native: '' }));
    lastCueIdx = -1;
    autoPausedIdx = -1;
    triggerBatchTranslation(0);
  });

  async function triggerBatchTranslation(startIdx) {
    if (translatingInFlight || !settings.licenseToken || cues.length === 0) return;
    const slice = cues.slice(startIdx, startIdx + 40);
    if (!slice.length || slice.every((c) => c.native)) return;

    translatingInFlight = true;
    try {
      const res = await new Promise((resolve) =>
        api.runtime.sendMessage(
          {
            type: 'TRANSLATE_BATCH',
            lines: slice.map((c) => c.target),
            sourceLang: settings.secondaryLang,
            targetLang: settings.primaryLang
          },
          resolve
        )
      );
      if (res?.ok && Array.isArray(res.translated)) {
        res.translated.forEach((tr, i) => {
          if (cues[startIdx + i]) cues[startIdx + i].native = tr;
        });
      }
    } finally {
      translatingInFlight = false;
    }
  }

  function ensureOverlay() {
    const host = document.fullscreenElement || document.body;
    if (!host) return null;
    if (!overlayEl) {
      overlayEl = document.createElement('div');
      overlayEl.id = 'dualsub-overlay-root';
    }
    if (overlayEl.parentElement !== host) host.appendChild(overlayEl);

    if (!popoverEl) {
      popoverEl = document.createElement('div');
      popoverEl.id = 'dualsub-dict-popover';
    }
    if (popoverEl.parentElement !== host) host.appendChild(popoverEl);
    return overlayEl;
  }

  function closePopover() {
    if (popoverEl) popoverEl.classList.remove('show');
  }

  async function openWordDictionary(word, cue, video) {
    const clean = word.replace(/^[^a-zA-Z0-9\u00C0-\u024F\u3040-\u9FFF]+|[^a-zA-Z0-9\u00C0-\u024F\u3040-\u9FFF]+$/g, '');
    if (!clean) return;
    if (video && !video.paused) video.pause();
    ensureOverlay();
    popoverEl.innerHTML = `<div class="dualsub-pop-head"><span class="dualsub-pop-word">${clean}</span><button class="dualsub-pop-btn" id="ds-pop-close">✕</button></div><div style="margin-top:8px;color:#a3a19c;font-size:13px">Mencari arti kontekstual...</div>`;
    popoverEl.classList.add('show');
    popoverEl.querySelector('#ds-pop-close').onclick = () => {
      closePopover();
      if (video) video.play().catch(() => {});
    };

    const res = await new Promise((resolve) =>
      api.runtime.sendMessage({ type: 'DEFINE_WORD', word: clean, sentence: cue.target }, resolve)
    );
    if (!res?.ok) {
      popoverEl.querySelector('div:nth-child(2)').textContent = res?.error || 'Aktifkan Trial/Pro Token di popup ekstensi untuk kamus AI.';
      return;
    }

    popoverEl.innerHTML = `
      <div class="dualsub-pop-head">
        <div>
          <span class="dualsub-pop-word">${res.word}</span>
          ${res.pronunciation ? `<span style="margin-left:8px;color:#a3a19c;font-size:12px">${res.pronunciation}</span>` : ''}
        </div>
        <button class="dualsub-pop-btn" id="ds-pop-close">✕</button>
      </div>
      <div style="margin-top:8px;font-weight:700;font-size:15px;color:#7cc48b">${res.translation}</div>
      ${res.nuance ? `<div style="margin-top:5px;font-size:12.5px;color:#a3a19c">${res.nuance}</div>` : ''}
      <div style="display:flex;gap:8px;margin-top:12px">
        <button class="dualsub-pop-btn primary" id="ds-save-vocab">+ Simpan ke Vocab Deck</button>
        <button class="dualsub-pop-btn" id="ds-resume">Lanjut Nonton</button>
      </div>
    `;
    popoverEl.querySelector('#ds-pop-close').onclick = closePopover;
    popoverEl.querySelector('#ds-resume').onclick = () => {
      closePopover();
      if (video) video.play().catch(() => {});
    };
    popoverEl.querySelector('#ds-save-vocab').onclick = async (e) => {
      const btn = e.currentTarget;
      btn.textContent = 'Menyimpan...';
      const saveRes = await new Promise((resolve) =>
        api.runtime.sendMessage(
          {
            type: 'SAVE_VOCAB',
            card: {
              word: res.word,
              translation: res.translation,
              pronunciation: res.pronunciation || '',
              contextSentence: cue.target,
              contextTranslation: cue.native || '',
              sourceLang: settings.secondaryLang,
              targetLang: settings.primaryLang,
              platform: PLATFORM,
              mediaTitle: document.title.slice(0, 100)
            }
          },
          resolve
        )
      );
      btn.textContent = saveRes?.ok ? '✓ Tersimpan di Vocab Deck' : 'Gagal menyimpan';
    };
  }

  function renderCue(cue, showNative, video, pausedByAuto) {
    const root = ensureOverlay();
    if (!root) return;
    if (!cue || !settings.enabled) {
      root.innerHTML = '';
      return;
    }

    const box = document.createElement('div');
    box.className = 'dualsub-box';

    const targetRow = document.createElement('div');
    targetRow.className = 'dualsub-line-target';
    targetRow.style.fontSize = `${settings.fontSize}px`;
    targetRow.style.color = settings.secondaryColor;

    cue.target.split(/(\s+)/).forEach((token) => {
      if (/^\s+$/.test(token)) {
        targetRow.appendChild(document.createTextNode(token));
      } else {
        const span = document.createElement('span');
        span.className = 'dualsub-word';
        span.textContent = token;
        span.onclick = (ev) => {
          ev.stopPropagation();
          openWordDictionary(token, cue, video);
        };
        targetRow.appendChild(span);
      }
    });
    box.appendChild(targetRow);

    if (showNative && cue.native) {
      const nativeRow = document.createElement('div');
      nativeRow.className = 'dualsub-line-native';
      nativeRow.style.fontSize = `${Math.max(14, settings.fontSize - 4)}px`;
      nativeRow.style.color = settings.primaryColor;
      nativeRow.textContent = cue.native;
      box.appendChild(nativeRow);
    }

    if (pausedByAuto) {
      const bar = document.createElement('div');
      bar.className = 'dualsub-pause-bar';
      const replayBtn = document.createElement('button');
      replayBtn.className = 'dualsub-pop-btn';
      replayBtn.textContent = '↺ Ulang Kalimat';
      replayBtn.onclick = () => {
        if (video) {
          video.currentTime = Math.max(0, (cue.start - settings.syncOffsetMs) / 1000);
          video.play().catch(() => {});
        }
      };
      const contBtn = document.createElement('button');
      contBtn.className = 'dualsub-pop-btn primary';
      contBtn.textContent = '▶ Lanjut';
      contBtn.onclick = () => {
        if (video) video.play().catch(() => {});
      };
      bar.append(replayBtn, contBtn);
      box.appendChild(bar);
    }

    root.innerHTML = '';
    root.appendChild(box);
  }

  // 4. Sync loop
  setInterval(() => {
    const video = document.querySelector('video');
    if (!video || !settings.enabled || cues.length === 0) {
      if (overlayEl) overlayEl.innerHTML = '';
      return;
    }

    const nowMs = Math.round(video.currentTime * 1000) + Number(settings.syncOffsetMs || 0);
    const idx = cues.findIndex((c) => nowMs >= c.start && nowMs <= c.end);

    if (idx === -1) {
      if (lastCueIdx !== -1) {
        lastCueIdx = -1;
        if (overlayEl) overlayEl.innerHTML = '';
      }
      return;
    }

    const cue = cues[idx];
    if (!cue.native) {
      triggerBatchTranslation(Math.max(0, idx - 2));
    }

    // Auto-pause near end of cue
    let pausedByAuto = false;
    if (settings.autoPause && autoPausedIdx !== idx && nowMs >= cue.end - 180 && !video.paused) {
      autoPausedIdx = idx;
      video.pause();
      pausedByAuto = true;
    }

    const delayMs = Number(settings.delayMs || 0);
    const showNative = delayMs <= 0 || nowMs >= cue.start + delayMs || pausedByAuto;
    renderCue(cue, showNative, video, pausedByAuto || (settings.autoPause && autoPausedIdx === idx && video.paused));
    lastCueIdx = idx;
  }, 160);
})();
