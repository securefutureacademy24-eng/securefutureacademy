# SFA Owner Companion

Android companion for the Secure Future Academy attendance portal. It pairs through a one-time 8-digit code, receives individual SMS jobs from the portal, and sends them through the SIM selected by the owner after SMS is turned on. The 8-digit field is a pairing code, not a telephone-number field. Student and guardian numbers are entered on the portal and must use international format, for example `+92 3XX XXX XXXX`. Saving a guardian number on a student profile marks that number verified for attendance notices.

WhatsApp automatic messages remain a separate provider feature in the portal. The companion app only opens WhatsApp draft chats.

## What is implemented

- Single-use, ten-minute pairing codes and revocable device tokens.
- SMS queue and one-at-a-time job claims through the portal.
- Android SMS permission prompt and explicit owner opt-in before SIM sends.
- Device token encrypted using Android Keystore.
- WhatsApp draft deep links from the portal, with a selectable attendance date and a separate open-chat action for each absent student.

When enabled, the Android foreground service polls the portal in the background and shows the age of its last successful queue check. Network errors appear in the notification and app status. The service holds a partial wake lock while enabled and asks Android to allow unrestricted battery use, which can increase battery drain. Reopening the app resumes the service if SMS was enabled. Startup never claims a queued message. Keep the phone online and check that the last-check age keeps refreshing; an ongoing notification alone does not prove a successful connection.

### Infinix Hot 40 Pro background settings

Android's unrestricted battery setting is separate from XOS background controls. In Phone Master (or XManager), enable **Auto-start management** for SFA Owner Companion. In Settings, open **Apps → App management → SFA Owner Companion → Battery** and allow background activity. If present, also allow it under **Apps → Special access → Background activity permissions**. Turn off Power Saving Mode while testing, allow background data, and pin the app in Recents. XOS menu names vary by software version. The app's battery button can appear to do nothing after Android has already granted unrestricted battery use; use its app-settings button to review XOS controls.

## Deploy the portal update

1. The Worker `sfa-attendance-test` is deployed with D1 binding `DB`; its latest deployment includes the phone pairing API.
2. Production variable `SFA_SMS_PROVIDER=sim` is configured. `SFA_SMS_SEND` is intentionally not `live`, and the portal SMS channel must remain off until the owner phone is paired and a controlled test is completed.
3. Install the latest owner companion APK from its EAS build page.
4. Open the portal's **Messages** page and click **Pair owner Android phone**. Enter the displayed 8 digits in the app. The code expires after ten minutes and is accepted once.
5. Grant SMS and notification permissions and turn on the app's SIM SMS service. Keep the phone online and confirm its ongoing notification is present.
6. Send a single test message only to a phone number controlled by the owner. After verifying delivery in the phone and portal log, set `SFA_SMS_SEND=live` in Worker settings and enable the intended SMS channel in the portal. Carrier charges apply.

### Past-date drafts and SMS catch-up

In the portal's **Messages** page, choose a past school date and **Absent students** to prepare WhatsApp drafts from attendance recorded on that exact date. Turn on **Draft WhatsApp** for parent absence notices if it is off. Open each draft, review it, then press **Send** inside WhatsApp; opening a draft does not send it.

For missed parent SMS, turn on **SMS** for parent absence notices and finish SMS activation. Each absent-student card then has **Queue SMS to this parent**. Clicking it queues only that student's message, uses the selected SIM, and skips any attendance/date/student message key already recorded. Keep the paired owner app online while the queue drains. The separate **Test SMS to owner** button sends only a sample to the owner. Enabling a channel today does not replay yesterday's scheduled job; use the past-date cards to catch up manually. Normal scheduled attendance sends remain tied to the current school day.

## Build and install the Android app

Builds from `D:\SFA Attendance\work\android-sim-app` in PowerShell:

```powershell
npm install
npx eas-cli@latest login
npx eas-cli@latest build --profile preview --platform android
```

The updated preview APK is version 1.0.6 (Android build 7); see its EAS build page after the build completes. Open the link on the Android phone or scan its QR code. Install the new APK before checking background delivery. Android and XOS can still stop services or limit network access, so successful idle-background polling must be confirmed on the phone and in the portal's device last-seen time.

## Pairing troubleshooting

- **Owner portal sign-in:** the owner username is `owner`; use the current `SFA_OWNER_PASSWORD` Worker secret as its password. The academy email is not the portal username.
- **Can't enter more than eight digits:** expected in the pairing box; paste only the short-lived code shown on the website. Do not enter the owner's phone number there.
- **Not paired with the site:** first deploy the updated Worker source above. An older deployment does not contain the phone-pairing API. Then generate a fresh code and retry.
- **Phone numbers:** enter them on the student/teacher profile in the portal, in international format with `+` and country code.
- If EAS reports the Expo project slug mismatch, keep `slug: "abdullah"` with project ID `84ba8ea0-6d2e-4994-a93c-8e3be41ea35b`; those values must stay linked.
