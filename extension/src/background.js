const api = globalThis.browser || globalThis.chrome;
const API_BASE = 'https://dualsub.naufalputra.my.id';

const DEFAULT_SETTINGS = {
  enabled: true,
  apiBase: API_BASE,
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

async function getSettings() {
  const res = await api.storage.sync.get(DEFAULT_SETTINGS);
  return { ...DEFAULT_SETTINGS, ...res };
}

async function postApi(path, body, settings) {
  const base = (settings.apiBase || API_BASE).replace(/\/$/, '');
  const res = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(settings.licenseToken ? { 'X-License-Token': settings.licenseToken } : {})
    },
    body: JSON.stringify({ ...body, licenseToken: settings.licenseToken })
  });
  return await res.json().catch(() => ({ ok: false, error: `HTTP ${res.status}` }));
}

api.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  (async () => {
    const settings = await getSettings();
    if (msg.type === 'GET_SETTINGS') {
      sendResponse({ ok: true, settings });
      return;
    }
    if (msg.type === 'SAVE_SETTINGS') {
      await api.storage.sync.set(msg.settings || {});
      sendResponse({ ok: true, settings: await getSettings() });
      return;
    }
    if (msg.type === 'VERIFY_LICENSE') {
      const merged = { ...settings, licenseToken: msg.licenseToken ?? settings.licenseToken };
      const data = await postApi('/api/ext/verify', {}, merged);
      sendResponse(data);
      return;
    }
    if (msg.type === 'TRANSLATE_BATCH') {
      const data = await postApi(
        '/api/ext/translate-batch',
        { lines: msg.lines, sourceLang: msg.sourceLang || settings.secondaryLang, targetLang: msg.targetLang || settings.primaryLang },
        settings
      );
      sendResponse(data);
      return;
    }
    if (msg.type === 'DEFINE_WORD') {
      const data = await postApi(
        '/api/ext/define-word',
        { word: msg.word, sentence: msg.sentence, sourceLang: settings.secondaryLang, targetLang: settings.primaryLang },
        settings
      );
      sendResponse(data);
      return;
    }
    if (msg.type === 'SAVE_VOCAB') {
      const data = await postApi('/api/vocab', msg.card || {}, settings);
      sendResponse(data);
      return;
    }
    sendResponse({ ok: false, error: 'Unknown message type' });
  })().catch((err) => sendResponse({ ok: false, error: err.message }));
  return true;
});
