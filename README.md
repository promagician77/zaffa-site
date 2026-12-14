# Face-scan wedding booth: demo page

Static page. Deploy this folder as it is: `npx vercel deploy --prod` (vercel.json sets no build step, noindex and a strict CSP).

Fictional client: Zaffa Booth, a UAE wedding booth company; fictional wedding of Hamad & Latifa, 18 December 2026. No real people, faces or brands.

## Measured

- Booth state machine: 12 scripted guests, 34 of 34 checks pass (auto-capture, Arabic-digit numbers, Gulf prefixes, email typo, idle resets, PIN lockout, a held-up phone photo never scanned).
- Kotlin port (android/src) compiled with kotlinc; agrees with the JavaScript engine on 48,956 state-machine steps, 31,800 camera frames, 3,003 phone numbers, 1,201 Arabic counts, 3,608 FTP uploads and 160 face searches.
- FTP intake over real connections on localhost: 3,608 uploads (82 dropped transfers, 24 repeat sends, 502 RAW files); all 3,000 photos indexed once. Shared-folder setup: 842 lost, 40 truncated and 11 duplicates indexed.
- QR round trip 300 of 300; WhatsApp and SES payload checks 0 errors, 2 of 2 negative controls caught.
- Phone normaliser vs libphonenumber-js: 2,997 of 3,003 agree (differences: inputs with a stray letter, rejected by the booth).
- Rekognition adapter with aws-sdk-client-mock: scan sent only to SearchFacesByImage, zeroed after, collection deleted on close, UAE region refused.
- Tests: 6,881 of 6,881 checks in 12 suites.
- Browser QA (Playwright + axe 4.14.1): 45 of 45 checks, 0 accessibility violations in 38 views, light and dark, 1360 and 390 px.

## Not measured

- Face matching accuracy on real faces (no real faces were used); the night model's scores are assumptions.
- Indexing speed on the 32-inch screen's processor; camera exposure and focus in a hall.
- Android-only code (CameraX, ML Kit, OpenCV, the embedded FTP server, lock task): not built here, no Android SDK on this machine.
- Real WhatsApp sends, Meta template approval, SES sending.
- Liveness against a video replayed on a phone.
- Prices marked "assumed" (S3 and data-out rates for the UAE region).
