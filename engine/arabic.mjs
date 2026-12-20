// Arabic-first text for the booth: Eastern Arabic digits, Arabic counting grammar, and every screen string.
// Counting follows the CLDR Arabic plural rule (zero, one, two, few 3-10, many 11-99, other) and Arabic
// noun agreement: 1 = singular + واحدة, 2 = dual (nominative -ان, accusative -ين), 3-10 = plural, 11+ = singular.

export const AR_DIGITS = '٠١٢٣٤٥٦٧٨٩';
export const toArabicDigits = (v) => String(v).replace(/[0-9]/g, (d) => AR_DIGITS[d]);

// Guests may type Eastern Arabic (٠-٩) or Persian (۰-۹) digits on the booth keyboard.
export function toLatinDigits(s) {
  let out = '';
  for (const ch of String(s)) {
    const c = ch.charCodeAt(0);
    if (c >= 0x660 && c <= 0x669) out += String.fromCharCode(48 + c - 0x660);
    else if (c >= 0x6f0 && c <= 0x6f9) out += String.fromCharCode(48 + c - 0x6f0);
    else out += ch;
  }
  return out;
}

export function arPlural(n) {
  if (n === 0) return 'zero';
  if (n === 1) return 'one';
  if (n === 2) return 'two';
  const m = n % 100;
  if (m >= 3 && m <= 10) return 'few';
  if (m >= 11 && m <= 99) return 'many';
  return 'other';
}

// "photo(s)" with its count. kase: 'nom' (subject) or 'acc' (object, e.g. after وجدنا).
export function photosAr(n, kase = 'nom') {
  switch (arPlural(n)) {
    case 'zero': return 'لا صور';
    case 'one': return 'صورة واحدة';
    case 'two': return kase === 'acc' ? 'صورتين' : 'صورتان';
    case 'few': return `${toArabicDigits(n)} صور`;
    default: return `${toArabicDigits(n)} صورة`;
  }
}

// "N photos selected": the adjective agrees with the dual; non-human plurals take feminine singular.
export function selectedAr(n) {
  if (n === 0) return 'لم تختر أي صورة';
  if (n === 2) return 'صورتان مختارتان';
  return `${photosAr(n)} مختارة`;
}

export const foundAr = (n) => (n === 0 ? 'لم نجد صورًا لك بعد' : `وجدنا ${photosAr(n, 'acc')} لك`);
export const sentAr = (n, channel) => `وصلتك ${photosAr(n)} ${channel === 'qr' ? 'على جوالك' : 'على واتساب'}`;

// "in N seconds" after خلال (genitive): ثانية واحدة, ثانيتين, ٣ ثوانٍ ... ١٠ ثوانٍ, ١١ ثانية.
export function secondsAr(n) {
  switch (arPlural(n)) {
    case 'zero': return 'لحظات';
    case 'one': return 'ثانية واحدة';
    case 'two': return 'ثانيتين';
    case 'few': return `${toArabicDigits(n)} ثوانٍ`;
    default: return `${toArabicDigits(n)} ثانية`;
  }
}

// "for N days" after لمدة: يوم واحد, يومين, ٧ أيام, ٣٠ يومًا, ١٠٠ يوم.
export function daysAr(n) {
  switch (arPlural(n)) {
    case 'zero': return 'لا أيام';
    case 'one': return 'يوم واحد';
    case 'two': return 'يومين';
    case 'few': return `${toArabicDigits(n)} أيام`;
    case 'many': return `${toArabicDigits(n)} يومًا`;
    default: return `${toArabicDigits(n)} يوم`;
  }
}

export const photosEn = (n) => `${n} photo${n === 1 ? '' : 's'}`;
export const secondsEn = (n) => `${n} second${n === 1 ? '' : 's'}`;

// Every string the guest sees, Arabic first with English underneath. Delivery is QR code or WhatsApp only.
export const TEXT = {
  steps: [{ ar: 'المسح', en: 'Scan' }, { ar: 'الصور', en: 'Photos' }, { ar: 'الإرسال', en: 'Send' }],
  scanTitle: { ar: 'انظر إلى الكاميرا', en: 'Look at the camera' },
  autoScan: { ar: 'مسح تلقائي', en: 'Auto scan' },
  searching: { ar: 'جاري التعرف على وجهك...', en: 'Finding your photos automatically…' },
  noTouch: { ar: 'لا حاجة للمس الشاشة', en: 'No need to touch the screen' },
  consent: { ar: 'نستخدم صورة وجهك للبحث فقط، وتُحذف فور انتهاء البحث', en: 'Your face is used only for this search and deleted straight after' },
  tapToSelect: { ar: 'اضغط لاختيار الصور', en: 'tap to select' },
  selectAll: { ar: 'تحديد الكل', en: 'Select all' },
  clearAll: { ar: 'إلغاء التحديد', en: 'Clear' },
  swipeMore: { ar: 'اسحب للأعلى لرؤية المزيد', en: 'Swipe up for more' },
  notMe: { ar: 'ليست صوري؟ أعد المسح', en: 'Not me? Scan again' },
  scanAgain: { ar: 'أعد المسح', en: 'Scan again' },
  next: { ar: 'التالي', en: 'Next' },
  sendTitle: { ar: 'أرسل صورك لنفسك', en: 'Send your photos to yourself' },
  edit: { ar: 'تعديل', en: 'Edit' },
  fastest: { ar: 'الأسرع', en: 'Fastest' },
  qrLine: { ar: 'امسح الرمز بكاميرا جوالك', en: 'Scan with your phone camera to download your photos' },
  or: { ar: 'أو', en: 'or' },
  whatsapp: { ar: 'واتساب', en: 'WhatsApp' },
  send: { ar: 'إرسال', en: 'Send' },
  sending: { ar: 'جاري الإرسال...', en: 'Sending…' },
  sentTitle: { ar: 'تم الإرسال!', en: 'Sent!' },
  checkWhatsApp: { ar: 'تحقق من واتساب', en: 'Check your WhatsApp' },
  checkPhone: { ar: 'صورك على جوالك', en: 'Your photos are on your phone' },
  thanks: { ar: 'شكراً لمشاركتنا الفرحة', en: 'Thank you for celebrating with us' },
  startAgain: { ar: 'ابدأ من جديد', en: 'Start again' },
  noPhotosTitle: { ar: 'لم نجد صورًا لك بعد', en: 'No photos of you yet' },
  noPhotosBody: { ar: 'الصور تصل من المصورين طوال الحفل. جرّب مرة أخرى بعد قليل', en: 'Photos arrive from the photographers all night. Try again a little later' },
  badPhone: { ar: 'تحقق من الرقم', en: 'Check the number' },
  gallery: { ar: 'صورك من الحفل', en: 'Your photos from the event' },
  newBadge: { ar: 'جديدة', en: 'New' },
  whatsappNumber: { ar: 'رقم واتساب', en: 'WhatsApp number' },
  back: { ar: 'رجوع', en: 'Back' },
  sendFailed: { ar: 'تعذّر الإرسال، جرّب رمز QR', en: 'Could not send. Try the QR code' },
  saveAll: { ar: 'حفظ الكل', en: 'Save all' },
  save: { ar: 'حفظ', en: 'Save' },
  viewPhotos: { ar: 'عرض الصور', en: 'View photos' },
  tapQr: { ar: 'وجّه كاميرا جوالك نحو الرمز', en: 'Point your phone camera at the code' },
  pinTitle: { ar: 'إعدادات الحفل', en: 'Event settings' },
  pinLocked: { ar: 'تم القفل مؤقتًا', en: 'Locked for a few minutes' },
  hints: {
    noFace: { ar: 'انظر إلى الكاميرا', en: 'Look at the camera' },
    closer: { ar: 'اقترب قليلاً', en: 'Come a little closer' },
    back: { ar: 'ابتعد قليلاً', en: 'Step back a little' },
    center: { ar: 'قف في منتصف الإطار', en: 'Stand in the middle' },
    turn: { ar: 'انظر مباشرة إلى الشاشة', en: 'Face the screen' },
    eyes: { ar: 'افتح عينيك', en: 'Eyes open' },
    still: { ar: 'اثبت لحظة', en: 'Hold still' },
    dark: { ar: 'الإضاءة خافتة، اقترب من الضوء', en: 'Too dark here, step into the light' },
    bright: { ar: 'الإضاءة قوية خلفك', en: 'Too much light behind you' },
    oneAtATime: { ar: 'شخص واحد في كل مرة', en: 'One person at a time' },
    blink: { ar: 'ارمش مرة واحدة', en: 'Blink once' },
    hold: { ar: 'ممتاز، لا تتحرك', en: 'Perfect, hold it' },
    captured: { ar: 'تم المسح', en: 'Scanned' },
  },
};

export function resetLineAr(n) { return `تعود الشاشة للبداية خلال ${secondsAr(n)}`; }
export function resetLineEn(n) { return `Resets in ${secondsEn(n)}`; }
