// Delivery: one gallery link per guest, sent the way the guest chose.
// WhatsApp only lets a business start a chat with an approved template, so the booth sends one utility
// template (cover photo + "View photos" button) instead of a message per photo. Email carries the same link.
export const TEMPLATE = Object.freeze({
  name: 'wedding_photos_ready',
  category: 'UTILITY',
  languages: {
    ar: { header: 'IMAGE', body: 'صورك من حفل {{1}} جاهزة. عدد الصور: {{2}}. الرابط يعمل لمدة {{3}} يومًا.', button: 'عرض الصور' },
    en: { header: 'IMAGE', body: 'Your photos from {{1}} are ready. Photos: {{2}}. The link works for {{3}} days.', button: 'View photos' },
  },
  buttonUrl: 'https://photos.example.com/g/{{1}}',
});

const B32 = 'abcdefghijkmnpqrstuvwxyz23456789'; // no l, o, 0, 1 so a token read aloud is unambiguous
export function galleryToken(randomBytes) {
  let bits = 0, val = 0, out = '';
  for (const b of randomBytes) { val = (val << 8) | b; bits += 8; while (bits >= 5) { out += B32[(val >>> (bits - 5)) & 31]; bits -= 5; } }
  if (bits > 0) out += B32[(val << (5 - bits)) & 31];
  return out;
}
export const galleryUrl = (token, base = 'https://photos.example.com') => `${base}/g/${token}`;

// WhatsApp Cloud API: POST /{phone-number-id}/messages
export function whatsappTemplate({ e164, token, coverMediaId, eventName, count, days = 30, lang = 'ar' }) {
  return {
    messaging_product: 'whatsapp',
    recipient_type: 'individual',
    to: e164.replace(/^\+/, ''),
    type: 'template',
    template: {
      name: TEMPLATE.name,
      language: { code: lang },
      components: [
        { type: 'header', parameters: [{ type: 'image', image: { id: coverMediaId } }] },
        { type: 'body', parameters: [{ type: 'text', text: eventName }, { type: 'text', text: String(count) }, { type: 'text', text: String(days) }] },
        { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: token }] },
      ],
    },
  };
}

// Amazon SES v2 SendEmail from the UAE region; a link, no attachments.
export function sesEmail({ to, token, eventName, count, from = 'Zaffa Booth <photos@example.com>', days = 30 }) {
  const url = galleryUrl(token);
  return {
    FromEmailAddress: from,
    Destination: { ToAddresses: [to] },
    Content: {
      Simple: {
        Subject: { Data: `صورك من حفل ${eventName} | Your photos from ${eventName}`, Charset: 'UTF-8' },
        Body: {
          Text: { Data: `صورك جاهزة (${count}). الرابط يعمل لمدة ${days} يومًا:\n${url}\n\nYour ${count} photos are ready. The link works for ${days} days:\n${url}`, Charset: 'UTF-8' },
        },
      },
    },
  };
}

// What a guest-facing message may contain: checks run on every payload before it is sent.
export function checkPayload(kind, p) {
  const errs = [];
  if (kind === 'whatsapp') {
    if (!/^\d{8,15}$/.test(p.to)) errs.push('to must be digits with country code, no +');
    if (p.type !== 'template') errs.push('a business-started chat must use an approved template');
    const comps = p.template?.components || [];
    const header = comps.find((c) => c.type === 'header');
    if (!header?.parameters?.[0]?.image?.id) errs.push('header image must be an uploaded media id');
    const body = comps.find((c) => c.type === 'body');
    if ((body?.parameters || []).length !== 3) errs.push('body needs 3 parameters');
    const btn = comps.find((c) => c.type === 'button');
    if (!btn || !/^[a-z2-9]{16,32}$/.test(btn.parameters?.[0]?.text || '')) errs.push('button needs the gallery token');
  } else if (kind === 'email') {
    if (!p.Destination?.ToAddresses?.[0]) errs.push('no recipient');
    if (p.Content?.Simple?.Attachments) errs.push('no attachments: send the link');
  }
  return errs;
}
