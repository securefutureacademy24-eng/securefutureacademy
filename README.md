# SFA Owner Companion

Android companion for the Secure Future Academy portal. It pairs with the owner account and provides quick access to attendance, test marks entry and review, monthly fee status, teacher attendance, and editable WhatsApp drafts.

## Features

- Academy logo splash with a 1.2-second loading animation.
- Secure one-time device pairing code and revocable owner device token.
- Quick attendance mark or correction using the portal’s existing attendance rules.
- Test marks entry and review, including absent and blank students.
- Monthly full-period fee tracking and collection view for the owner.
- Teacher absence and late-arrival records.
- WhatsApp drafts for absent/on-leave students, missing teacher attendance, and overdue fee periods. The app opens a prefilled chat; the owner reviews and sends it manually in WhatsApp.

The app does not send SMS or automate WhatsApp messages. It does not request SMS or phone-state permissions. Fees are owner-only; teachers cannot access fee data.

## Pair the app

1. Open **Messages** in the owner portal and choose **Pair owner Android phone**.
2. Enter the one-time 8-digit code in the app. The code expires after ten minutes and can be used once.
3. To disconnect, use **Disconnect** in the app or revoke the paired device from the portal.

## Build an Android preview

Run these commands in PowerShell from `D:\SFA Attendance\work\android-sim-app`:

```powershell
npm install
npx eas-cli@latest login
npx eas-cli@latest build --profile preview --platform android
```

The app uses Expo project ID `84ba8ea0-6d2e-4994-a93c-8e3be41ea35b` and slug `abdullah`; keep them paired in `app.json`.

## Troubleshooting

- **Pairing fails:** deploy the portal Worker update first, then generate a new code and retry.
- **Portal API unavailable:** confirm the Worker is deployed and the owner account is active.
- **WhatsApp draft does not open:** install/update WhatsApp and make sure the student has a guardian WhatsApp number saved in the portal.
