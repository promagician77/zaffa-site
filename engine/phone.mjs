// WhatsApp numbers typed on the booth. Guests type Arabic or Latin digits, with spaces, a leading 0,
// 00 or + and a country code. UAE is the default; Gulf guests can switch the prefix.
// Mobile patterns are taken from Google's libphonenumber metadata (Apache-2.0); tests check this
// normaliser against libphonenumber-js on random inputs.
import { toLatinDigits } from './arabic.mjs';

export const COUNTRIES = [
  { cc: '971', iso: 'AE', ar: 'الإمارات', en: 'UAE', trunk0: true, mobile: '5[02-68]\\d{7}', len: 9, hint: '5X XXX XXXX' },
  { cc: '966', iso: 'SA', ar: 'السعودية', en: 'Saudi Arabia', trunk0: true, mobile: '579[0-8]\\d{5}|5(?:[013-689]\\d|7[0-8])\\d{6}', len: 9, hint: '5X XXX XXXX' },
  { cc: '968', iso: 'OM', ar: 'عُمان', en: 'Oman', trunk0: false, mobile: '(?:1505|90[1-9]\\d)\\d{4}|(?:7[124-9]|9[1-9])\\d{6}', len: 8, hint: '9XXX XXXX' },
  { cc: '965', iso: 'KW', ar: 'الكويت', en: 'Kuwait', trunk0: false, mobile: '(?:41\\d\\d|5(?:(?:[05]\\d|1[0-7]|6[56])\\d|2(?:22|5[25])|7(?:55|77)|88[58]|999)|6(?:(?:0[034679]|5[015-9]|6\\d)\\d|1(?:00|11|6[16])|2[26]2|3[36]3|4[46]4|7(?:0[013-9]|[67]\\d)|8[68]8|9(?:[069]\\d|3[039]))|9(?:(?:[04679]\\d|8[057-9])\\d|1(?:00|1[01]|99)|2(?:00|2\\d)|3(?:00|3[03])|5(?:00|5\\d)))\\d{4}', len: 8, hint: '5XXX XXXX' },
  { cc: '973', iso: 'BH', ar: 'البحرين', en: 'Bahrain', trunk0: false, mobile: '(?:3(?:[0-79]\\d|8[0-57-9])\\d|6(?:3(?:00|33|6[16])|441|6(?:3[03-9]|[69]\\d|7[0-689])))\\d{4}', len: 8, hint: '3XXX XXXX' },
  { cc: '974', iso: 'QA', ar: 'قطر', en: 'Qatar', trunk0: false, mobile: '[35-7]\\d{7}', len: 8, hint: '5XXX XXXX' },
];
const BY_CC = Object.fromEntries(COUNTRIES.map((c) => [c.cc, { ...c, re: new RegExp(`^(?:${c.mobile})$`) }]));

export function normalizePhone(input, selectedCc = '971') {
  let s = toLatinDigits(String(input ?? '')).trim();
  s = s.replace(/[\s ‎‏\-().\/]/g, '');
  if (s === '') return { ok: false, reason: 'empty' };
  if (s.startsWith('00')) s = '+' + s.slice(2);
  let cc = selectedCc;
  let national;
  if (s.startsWith('+')) {
    const digits = s.slice(1);
    if (!/^\d+$/.test(digits)) return { ok: false, reason: 'not-digits' };
    const found = Object.keys(BY_CC).find((c) => digits.startsWith(c));
    if (!found) return { ok: false, reason: 'unsupported-country' };
    cc = found;
    national = digits.slice(found.length);
  } else {
    if (!/^\d+$/.test(s)) return { ok: false, reason: 'not-digits' };
    national = s;
    const c = BY_CC[cc];
    if (c.trunk0 && national.startsWith('0')) national = national.slice(1);
    else if (national.startsWith(cc) && national.length === cc.length + c.len) national = national.slice(cc.length);
  }
  const c = BY_CC[cc];
  if (!c) return { ok: false, reason: 'unsupported-country' };
  if (c.trunk0 && national.startsWith('0') && national.length === c.len + 1) national = national.slice(1);
  if (national.length !== c.len) return { ok: false, reason: national.length < c.len ? 'too-short' : 'too-long', cc };
  if (!c.re.test(national)) return { ok: false, reason: 'not-mobile', cc };
  return { ok: true, cc, national, e164: `+${cc}${national}` };
}

// Shown in the input: groups like the design's "5X XXX XXXX".
export function formatNational(national, cc = '971') {
  const d = String(national);
  if (cc === '971' || cc === '966') return [d.slice(0, 2), d.slice(2, 5), d.slice(5)].filter(Boolean).join(' ');
  return [d.slice(0, 4), d.slice(4)].filter(Boolean).join(' ');
}
