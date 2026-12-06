# SFA Owner SMS Companion

Android companion for the Secure Future Academy attendance portal. Uses the phone's selected SIM for individual SMS sends. WhatsApp automatic sending remains in the portal provider; this app only opens WhatsApp drafts.

## Current status

Expo project scaffold is configured to the project ID supplied by the owner. The visible app is a setup screen only. The portal pairing/queue API, native `SmsManager` module, secure credential storage, APK build, and physical-device SMS test are not complete. It currently sends nothing; do not treat it as a working client.

## Intended flow

1. Owner signs into the portal and creates a short-lived pairing code.
2. Android app redeems that code once and stores a revocable device credential in Android Keystore-backed storage.
3. App polls the portal for one SMS job, shows its recipient and text, then sends only after owner enables SIM sending.
4. App reports sent/failed status; portal prevents duplicate delivery and logs each message.
5. WhatsApp drafts open the chosen chat. No WhatsApp auto-send is done by this app.

## Cloud build route

No Android Studio, JDK, or Android SDK is needed on the PC for EAS cloud builds. Node.js/npm and an Expo account are still needed to submit builds, or use an online Codespace with Node.js. After the native SMS module and portal API are completed:

1. `npm install`
2. `npx eas-cli@latest login`
3. `npx eas-cli@latest build --profile preview --platform android`
4. Install the generated APK on the academy's Android phone.

Use an Android 8+ phone and test only to the owner's own number first. Carrier limits and charges still apply. The phone app uses SIM SMS and WhatsApp drafts only; official automatic WhatsApp stays in the portal.
