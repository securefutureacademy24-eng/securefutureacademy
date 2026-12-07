# SFA Owner Companion

Android companion for the Secure Future Academy attendance portal. It pairs through a one-time 8-digit code, receives individual SMS jobs from the portal, and sends them through the phone's default SIM after the owner turns SMS on. The 8-digit field is a pairing code, not a telephone-number field. Student and guardian numbers are entered on the portal and must use international format, for example `+923001234567`.

WhatsApp automatic messages remain a separate provider feature in the portal. The companion app only opens WhatsApp draft chats.

## What is implemented

- Single-use, ten-minute pairing codes and revocable device tokens.
- SMS queue and one-at-a-time job claims through the portal.
- Android SMS permission prompt and explicit owner opt-in before SIM sends.
- Device token encrypted using Android Keystore.
- WhatsApp draft deep links from the portal.

When enabled, the Android foreground service polls the portal in the background and shows an ongoing notification. The phone must remain online. Android may stop long-running background services, so the owner should check the notification and portal delivery log during the school day.

## Deploy the portal update

1. The Worker `sfa-attendance-test` is deployed with D1 binding `DB`; its latest deployment includes the phone pairing API.
2. Production variable `SFA_SMS_PROVIDER=sim` is configured. `SFA_SMS_SEND` is intentionally not `live`, and the portal SMS channel must remain off until the owner phone is paired and a controlled test is completed.
3. Install the latest owner companion APK from the EAS build page: https://expo.dev/artifacts/eas/cs8Vv1wjxbqlLLBhhBzNhV3tP-c3nuf9eGcqrsnWDTE.apk
4. Open the portal's **Messages** page and click **Pair owner Android phone**. Enter the displayed 8 digits in the app. The code expires after ten minutes and is accepted once.
5. Grant SMS and notification permissions and turn on the app's SIM SMS service. Keep the phone online and confirm its ongoing notification is present.
6. Send a single test message only to a phone number controlled by the owner. After verifying delivery in the phone and portal log, set `SFA_SMS_SEND=live` in Worker settings and enable the intended SMS channel in the portal. Carrier charges apply.

## Build and install the Android app

The current preview APK is already built. Future builds from `D:\SFA Attendance\work\android-sim-app` in PowerShell:

```powershell
npm install
npx eas-cli@latest login
npx eas-cli@latest build --profile preview --platform android
```

The EAS build page for the current APK is https://expo.dev/accounts/abdullah42s-team/projects/abdullah/builds/a0d2ef26-adc8-4c29-b656-359bfddd54e6. The APK is version 1.0.1 (Android build 2). Install it on the owner's phone and follow the pairing steps above.

## Pairing troubleshooting

- **Owner portal sign-in:** the owner username is `owner`; use the current `SFA_OWNER_PASSWORD` Worker secret as its password. The academy email is not the portal username.
- **Can't enter more than eight digits:** expected in the pairing box; paste only the short-lived code shown on the website. Do not enter the owner's phone number there.
- **Not paired with the site:** first deploy the updated Worker source above. An older deployment does not contain the phone-pairing API. Then generate a fresh code and retry.
- **Phone numbers:** enter them on the student/teacher profile in the portal, in international format with `+` and country code.
- If EAS reports the Expo project slug mismatch, keep `slug: "abdullah"` with project ID `84ba8ea0-6d2e-4994-a93c-8e3be41ea35b`; those values must stay linked.
