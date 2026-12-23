const api = globalThis.browser || globalThis.chrome;

const els = {
  licenseToken: document.getElementById('licenseToken'),
  primaryLang: document.getElementById('primaryLang'),
  secondaryLang: document.getElementById('secondaryLang'),
  delayMs: document.getElementById('delayMs'),
  syncOffsetMs: document.getElementById('syncOffsetMs'),
  enabled: document.getElementById('enabled'),
  autoPause: document.getElementById('autoPause'),
  saveBtn: document.getElementById('saveBtn'),
  status: document.getElementById('status'),
  planBadge: document.getElementById('planBadge')
};

function renderBadge(verifyRes) {
  if (verifyRes?.ok && verifyRes.license?.isProActive) {
    els.planBadge.className = 'badge ok';
    els.planBadge.textContent = verifyRes.license.isTrial
      ? `Trial · ${verifyRes.license.daysLeft}d`
      : `Pro · ${verifyRes.license.daysLeft}d`;
  } else {
    els.planBadge.className = 'badge';
    els.planBadge.textContent = 'Free / Expired';
  }
}

api.runtime.sendMessage({ type: 'GET_SETTINGS' }, (res) => {
  if (!res?.ok) return;
  const s = res.settings;
  els.licenseToken.value = s.licenseToken || '';
  els.primaryLang.value = s.primaryLang || 'id';
  els.secondaryLang.value = s.secondaryLang || 'en';
  els.delayMs.value = String(s.delayMs || 0);
  els.syncOffsetMs.value = String(s.syncOffsetMs || 0);
  els.enabled.checked = s.enabled !== false;
  els.autoPause.checked = Boolean(s.autoPause);
  if (s.licenseToken) {
    api.runtime.sendMessage({ type: 'VERIFY_LICENSE', licenseToken: s.licenseToken }, renderBadge);
  }
});

els.saveBtn.addEventListener('click', () => {
  const updated = {
    licenseToken: els.licenseToken.value.trim(),
    primaryLang: els.primaryLang.value,
    secondaryLang: els.secondaryLang.value,
    delayMs: Number(els.delayMs.value) || 0,
    syncOffsetMs: Number(els.syncOffsetMs.value) || 0,
    enabled: els.enabled.checked,
    autoPause: els.autoPause.checked
  };
  els.status.textContent = 'Menyimpan...';
  api.runtime.sendMessage({ type: 'SAVE_SETTINGS', settings: updated }, () => {
    if (!updated.licenseToken) {
      els.status.textContent = 'Pengaturan disimpan (tanpa token Pro).';
      renderBadge(null);
      return;
    }
    api.runtime.sendMessage({ type: 'VERIFY_LICENSE', licenseToken: updated.licenseToken }, (v) => {
      renderBadge(v);
      els.status.textContent = v?.ok ? `Terhubung: ${v.email}` : (v?.error || 'Token tidak valid.');
    });
  });
});
