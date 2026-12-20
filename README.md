# Face-scan photo booth: demo page (simple version)

Static page. Deploy this folder as it is: `npx vercel deploy --prod` (vercel.json sets no build step, noindex and a strict CSP; `.vercelignore` keeps `tests/` and this file off the site).

Fictional client: Zaffa Booth, a UAE photo booth company; fictional event of Hamad & Latifa, 7 January 2027. No real people, faces or brands.

## What changed after the call with the client

- One guest at a time: the booth searches only for the person standing in the frame. The scripted "cousin / close family" guests and the wedding-night model are gone; the page has three neutral guests.
- Email removed everywhere (screens, state machine, text, delivery code). Delivery is QR code or WhatsApp.
- Watermark on every delivered copy: brand text, event name and date, left or right corner, set in staff settings with a live preview.
- Live photos: the photographers' cameras keep uploading while the page is open; each photo becomes searchable about 2 to 4 seconds after the shutter and is marked "New" on the booth. "Photographer takes a photo of Guest N" shows a late guest finding a photo seconds after it is taken.
- A theme per event (navy & gold, ivory & rose, emerald & gold), set in staff settings.
- The guest's phone is shown: the WhatsApp message (one template with a watermarked cover photo and a link) and the gallery page the QR code opens.
- One-click demos under the phone: "▶ QR code" and "▶ WhatsApp" play a whole visit on the booth (scan, pick three photos, Next, QR or number pad) with a tap ring on each step, and end with the result on the phone. A real touch on the booth screen stops a run. The phone's hint also says what to tap next when someone tries it by hand.
- The seven technical tabs (night model, FTP intake, matching and privacy, running costs, kiosk, files) were removed; a short "How it works" and "Behind the screen" remain.

## Files

- `index.html`, `app.js`, `app.css`: the page.
- `engine/booth.mjs`: the four screens as one pure state machine (scan, photos, send with number pad, done, PIN, settings).
- `engine/capture.mjs`, `engine/feed.mjs`: auto-capture gate (one face in the oval, steady, blink) and scripted camera frames.
- `engine/event.mjs`: the live event (photos arriving from three cameras, search for one guest).
- `engine/watermark.mjs`: watermark layout, the same proportions the Android app draws on the 2048-pixel delivery copy.
- `engine/delivery.mjs`: gallery token, WhatsApp template payload and checks.
- `engine/arabic.mjs`, `engine/phone.mjs`: Arabic text and counting grammar; UAE and Gulf WhatsApp numbers.
- `engine/ingest.mjs`, `engine/faceindex.mjs`: FTP intake rules and on-booth face index (unchanged; not used by the page).
- `tests/run.mjs`: engine tests, `node tests/run.mjs`.

## Measured (20 December 2026)

- Engine tests: 162,111 of 162,111 checks in 6 suites. Includes the WhatsApp, QR, wrong-number, failed-send, no-photos, idle, two-people, phone-photo and staff flows; Arabic counts 0 to 2,000; and 1,000 random event streams (160,000 steps) with no case of a scan held outside the search, a number held outside sending, or anything left on the Scan screen.
- Browser (Chrome via Playwright): every flow above run on the page, also with the CSP from vercel.json; no console errors. The one-click runs end on the phone's gallery: WhatsApp in about 16 s, QR in about 8 s; touching the booth stops a run.
- The QR code on the Send screen, captured from the page, decodes back to the guest's gallery link (OpenCV).
- axe-core 4.14.1: 0 violations in 32 views (8 screens, light and dark, 1366 and 390 px wide).

## Not measured

- Face matching on real faces (the photos are drawings and the search is exact by design); indexing speed on the 32-inch screen.
- Android-only parts: CameraX, ML Kit, the embedded FTP server, lock task, Canvas watermarking.
- Real WhatsApp sends and Meta template approval.
