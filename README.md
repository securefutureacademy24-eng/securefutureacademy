# SFA Owner Companion

Android companion for the Secure Future Academy attendance portal. It pairs through a one-time 8-digit code, receives individual SMS jobs from the portal, and sends them through the phone's default SIM after the owner turns SMS on. The 8-digit field is a pairing code, not a telephone-number field. Student and guardian numbers are entered on the portal and must use international format, for example `+923001234567`.

WhatsApp automatic messages remain a separate provider feature in the portal. The companion app only opens WhatsApp draft chats.

## What is implemented

- Single-use, ten-minute pairing codes and revocable device tokens.
- SMS queue and one-at-a-time job claims through the portal.
- Android SMS permission prompt and explicit owner opt-in before SIM sends.
- Device token encrypted using Android Keystore.
- WhatsApp draft deep links from the portal.

When enabled, the Android foreground service polls the portal in the background and shows an ongoing notification. The phone must remain online. Android may stop long-running background services, so the owner should check the notification and portal delivery log during the school day. Current Android builds are not produced in this workspace because the EAS service is unreachable here; use the cloud build steps below from a networked PC.

## Deploy the portal update

1. In the Cloudflare Worker editor for `sfa-attendance-test`, replace the Worker source with `outputs/sfa-attendance-portal-worker.mjs` and deploy it.
2. Keep the existing D1 binding named `DB` and the worker secrets already configured.
3. In Worker settings, add `SFA_SMS_PROVIDER=sim` and `SFA_SMS_SEND=live` only when ready to allow SIM SMS. Leave attendance SMS toggles off until a test device is paired.
4. Open the portal's **Messages** page and click **Pair owner Android phone**. Enter the displayed 8 digits in the app. The code expires after ten minutes and is accepted once.

## Build and install the Android app

From `D:\SFA Attendance\work\android-sim-app` in PowerShell:

```powershell
npm install
npx eas-cli@latest login
npx eas-cli@latest build --profile preview --platform android
```

Download the resulting APK from the EAS build page, install it on the owner's Android phone, pair it, and enable SIM SMS. First test with one attendance message to a number controlled by the owner. Carrier charges apply.

## Pairing troubleshooting

- **Can't enter more than eight digits:** expected in the pairing box; paste only the short-lived code shown on the website. Do not enter the owner's phone number there.
- **Not paired with the site:** first deploy the updated Worker source above. An older deployment does not contain the phone-pairing API. Then generate a fresh code and retry.
- **Phone numbers:** enter them on the student/teacher profile in the portal, in international format with `+` and country code.
- If EAS reports the Expo project slug mismatch, keep `slug: "abdullah"` with project ID `84ba8ea0-6d2e-4994-a93c-8e3be41ea35b`; those values must stay linked.
