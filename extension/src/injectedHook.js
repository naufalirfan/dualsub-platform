/**
 * Page-context subtitle network interceptor (injected via web_accessible_resources)
 * Captures subtitle payloads from Netflix, Disney+, Prime Video, HBO Max, and YouTube.
 */
(function () {
  if (window.__DUALSUB_HOOKED__) return;
  window.__DUALSUB_HOOKED__ = true;

  function isSubtitleUrl(url) {
    if (!url || typeof url !== 'string') return false;
    return (
      /\/api\/timedtext/i.test(url) ||
      /nflxvideo\.net.*\?(o|v)=/i.test(url) ||
      /\.(vtt|ttml2?|dfxp|srt)(\?|$)/i.test(url) ||
      /subtitles|captions|timedtext/i.test(url)
    );
  }

  function emit(url, body) {
    if (!body || body.length < 20 || body.length > 5_000_000) return;
    window.postMessage({ source: 'DUALSUB_TRACK', url, body }, '*');
  }

  const origFetch = window.fetch;
  window.fetch = async function (...args) {
    const res = await origFetch.apply(this, args);
    try {
      const reqUrl = typeof args[0] === 'string' ? args[0] : args[0]?.url || '';
      if (isSubtitleUrl(reqUrl)) {
        res.clone().text().then((txt) => emit(reqUrl, txt)).catch(() => {});
      }
    } catch {
      // ignore
    }
    return res;
  };

  const origOpen = XMLHttpRequest.prototype.open;
  const origSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.open = function (method, url, ...rest) {
    this.__dualsubUrl = typeof url === 'string' ? url : '';
    return origOpen.call(this, method, url, ...rest);
  };
  XMLHttpRequest.prototype.send = function (...args) {
    if (isSubtitleUrl(this.__dualsubUrl)) {
      this.addEventListener('load', () => {
        try {
          if (typeof this.responseText === 'string') emit(this.__dualsubUrl, this.responseText);
        } catch {
          // ignore
        }
      });
    }
    return origSend.apply(this, args);
  };
})();
