// Running cost per wedding from the night's counts and list prices (checked December 2026, USD).
// Prices that were not confirmed for the exact region are marked `assumed` and shown that way on the page.
export const PRICES = Object.freeze({
  checked: '2026-12-13',
  rekognition: { perImage: 0.001, perFaceMonth: 0.00001, note: 'Group 1 APIs (IndexFaces, SearchFacesByImage), first 1M images a month; US East list price, region price may differ', source: 'aws.amazon.com/rekognition/pricing' },
  ninepic: { payg: 0.03, business: 0.02, businessYear: 350, note: 'API keys only on Business ($350/year + $0.02 a photo)', source: '9pic.ai/pricing' },
  whatsapp: { utilityUAE: 0.0157, serviceUAE: 0.0157, marketingUAE: 0.0576, freeServicePerMonth: 1000, note: 'Per delivered message from 1 Oct 2026; service replies free for the first 1,000 a month per number', source: 'developers.facebook.com WhatsApp pricing + UAE rate card' },
  ses: { per1000: 0.1, note: 'a la carte outbound; SES pricing plans are not offered in the UAE region', source: 'aws.amazon.com/ses/pricing' },
  s3: { perGBMonth: 0.025, assumed: true, note: 'assumed S3 Standard rate for me-central-1; check the AWS calculator' },
  transfer: { perGB: 0.11, assumed: true, note: 'assumed data-out rate for guests downloading from the UAE region' },
  lambda: { perWedding: 0.02, assumed: true, note: 'assumed: a few thousand short API calls' },
});

const money = (x) => Math.round(x * 10000) / 10000;

// counts: { photos, facesDetected, searches, uniqueUploaded, uploadGB, delivered: {qr, whatsapp, email}, photosPicked }
export function perWedding(counts, opts = {}) {
  const o = { retentionDays: 30, weddingsPerYear: 60, deliveryMB: 1.2, guestOpensRatio: 1, ...opts };
  const P = PRICES;
  const downloadGB = (counts.photosPicked * o.deliveryMB * o.guestOpensRatio) / 1024;
  const delivery = {
    whatsapp: money(counts.delivered.whatsapp * P.whatsapp.utilityUAE),
    email: money((counts.delivered.email / 1000) * P.ses.per1000),
    storage: money(counts.uploadGB * P.s3.perGBMonth * (o.retentionDays / 30)),
    downloads: money(downloadGB * P.transfer.perGB),
    api: P.lambda.perWedding,
  };
  const deliveryTotal = money(Object.values(delivery).reduce((s, x) => s + x, 0));
  const options = {
    booth: { label: 'Match on the booth', matching: 0, faceStorage: 0 },
    rekognition: {
      label: 'Amazon Rekognition (outside the UAE)',
      matching: money((counts.photos + counts.searches) * P.rekognition.perImage),
      faceStorage: money(counts.facesDetected * P.rekognition.perFaceMonth * (Math.min(o.retentionDays, 30) / 30)),
    },
    ninepic: {
      label: '9Pic API (Business plan)',
      matching: money(counts.photos * P.ninepic.business + P.ninepic.businessYear / o.weddingsPerYear),
      faceStorage: 0,
    },
  };
  for (const k of Object.keys(options)) {
    const x = options[k];
    x.delivery = deliveryTotal;
    x.total = money(x.matching + x.faceStorage + deliveryTotal);
  }
  // Sending each photo as its own WhatsApp message instead of one message with a link.
  const perPhotoMessages = Math.round(counts.photosPicked * (counts.delivered.whatsapp / Math.max(1, counts.delivered.qr + counts.delivered.whatsapp + counts.delivered.email)));
  return { delivery, deliveryTotal, options, downloadGB, whatsappPerPhoto: { messages: perPhotoMessages, cost: money(perPhotoMessages * P.whatsapp.serviceUAE) } };
}
