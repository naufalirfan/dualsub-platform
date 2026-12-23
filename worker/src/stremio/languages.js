export const LANGUAGES = [
  { code2: 'id', code3: 'ind', subdl: 'ID', osCom: 'id', subsource: 'indonesian', name: 'Indonesian', nativeName: 'Bahasa Indonesia' },
  { code2: 'en', code3: 'eng', subdl: 'EN', osCom: 'en', subsource: 'english', name: 'English', nativeName: 'English' },
  { code2: 'ms', code3: 'msa', subdl: 'MS', osCom: 'ms', subsource: 'malay', name: 'Malay', nativeName: 'Bahasa Melayu' },
  { code2: 'ja', code3: 'jpn', subdl: 'JA', osCom: 'ja', subsource: 'japanese', name: 'Japanese', nativeName: '日本語' },
  { code2: 'ko', code3: 'kor', subdl: 'KO', osCom: 'ko', subsource: 'korean', name: 'Korean', nativeName: '한국어' },
  { code2: 'zh', code3: 'zho', subdl: 'ZH_BG', osCom: 'zh-cn', subsource: 'chinese_bg_code', name: 'Chinese (Simplified)', nativeName: '中文' },
  { code2: 'es', code3: 'spa', subdl: 'ES', osCom: 'es', subsource: 'spanish', name: 'Spanish', nativeName: 'Español' },
  { code2: 'fr', code3: 'fra', subdl: 'FR', osCom: 'fr', subsource: 'french', name: 'French', nativeName: 'Français' },
  { code2: 'de', code3: 'deu', subdl: 'DE', osCom: 'de', subsource: 'german', name: 'German', nativeName: 'Deutsch' },
  { code2: 'ar', code3: 'ara', subdl: 'AR', osCom: 'ar', subsource: 'arabic', name: 'Arabic', nativeName: 'العربية' },
  { code2: 'th', code3: 'tha', subdl: 'TH', osCom: 'th', subsource: 'thai', name: 'Thai', nativeName: 'ไทย' },
  { code2: 'vi', code3: 'vie', subdl: 'VI', osCom: 'vi', subsource: 'vietnamese', name: 'Vietnamese', nativeName: 'Tiếng Việt' },
  { code2: 'pt', code3: 'por', subdl: 'PT', osCom: 'pt-br', subsource: 'portuguese', name: 'Portuguese', nativeName: 'Português' },
  { code2: 'ru', code3: 'rus', subdl: 'RU', osCom: 'ru', subsource: 'russian', name: 'Russian', nativeName: 'Русский' },
  { code2: 'hi', code3: 'hin', subdl: 'HI', osCom: 'hi', subsource: 'hindi', name: 'Hindi', nativeName: 'हिन्दी' },
  { code2: 'tr', code3: 'tur', subdl: 'TR', osCom: 'tr', subsource: 'turkish', name: 'Turkish', nativeName: 'Türkçe' },
  { code2: 'it', code3: 'ita', subdl: 'IT', osCom: 'it', subsource: 'italian', name: 'Italian', nativeName: 'Italiano' },
  { code2: 'nl', code3: 'nld', subdl: 'NL', osCom: 'nl', subsource: 'dutch', name: 'Dutch', nativeName: 'Nederlands' }
];

const byCode = new Map();
for (const lang of LANGUAGES) {
  byCode.set(lang.code2.toLowerCase(), lang);
  byCode.set(lang.code3.toLowerCase(), lang);
  byCode.set(lang.subdl.toLowerCase(), lang);
  byCode.set(lang.osCom.toLowerCase(), lang);
  byCode.set(lang.subsource.toLowerCase(), lang);
  byCode.set(lang.name.toLowerCase(), lang);
}
byCode.set('may', byCode.get('ms'));
byCode.set('chi', byCode.get('zh'));
byCode.set('zh-tw', byCode.get('zh'));
byCode.set('fre', byCode.get('fr'));
byCode.set('ger', byCode.get('de'));
byCode.set('pob', byCode.get('pt'));
byCode.set('dut', byCode.get('nl'));

export function getLanguage(code) {
  if (!code) return LANGUAGES[0];
  return (
    byCode.get(String(code).trim().toLowerCase()) || {
      code2: String(code).slice(0, 2).toLowerCase(),
      code3: String(code).slice(0, 3).toLowerCase(),
      subdl: String(code).slice(0, 2).toUpperCase(),
      osCom: String(code).slice(0, 2).toLowerCase(),
      subsource: String(code).toLowerCase(),
      name: String(code).toUpperCase(),
      nativeName: String(code).toUpperCase()
    }
  );
}
