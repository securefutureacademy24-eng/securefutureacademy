# D1 backup and restore walkthrough

The portal stores academy records in the Cloudflare D1 database named `sfa-attendance`. Cloudflare D1 Time Travel creates automatic restore points; on the Workers Free plan the documented window is seven days. For a longer recovery window, keep separate SQL exports in a protected location.

## Before an incident

From PowerShell in the portal repository:

```powershell
npx wrangler login
npx wrangler d1 info sfa-attendance
npx wrangler d1 export sfa-attendance --remote --output=./sfa-attendance-backup.sql
```

Confirm that the D1 info output says `version: production`. Treat the SQL export as sensitive because it contains student and family information. Store it in a restricted, encrypted backup location, separate from the laptop and repository. Periodically restore a copy into a separate test database and verify that the portal can read the expected records; never test by restoring over production.

## Recover from an accidental change

1. Stop changes to the affected data where practical. Record roughly when the mistake happened and what records changed.
2. Export the current live database before restoring:

   ```powershell
   npx wrangler d1 export sfa-attendance --remote --output=./sfa-attendance-before-restore.sql
   ```

3. Ask D1 for the nearest bookmark at or before an **approximate** time just before the problem. Example for 11 December 2026 at 9:00 AM Pakistan time (UTC+05:00):

   ```powershell
   npx wrangler d1 time-travel info sfa-attendance --timestamp="2026-12-11T09:00:00+05:00"
   ```

   You do not need to know the exact second or minute. Cloudflare maps the timestamp to a deterministic bookmark. If uncertain about the time, check several approximate times and review which one is safely before the unwanted change.

4. Only after checking the target and confirming the current SQL export, restore to the chosen point:

   ```powershell
   npx wrangler d1 time-travel restore sfa-attendance --timestamp="2026-12-11T09:00:00+05:00"
   ```

   Replace the sample timestamp with the time you checked. Wrangler prompts for confirmation. This overwrites the live database; writes after the selected point will be lost. The command returns a previous bookmark that can undo the restore.

5. Open the portal and verify the affected attendance, student records, messages, and results. If the restored point was wrong, use the previous bookmark from the restore output to restore back.

If the incident is older than the Free plan's seven-day window, use a separately stored SQL export. D1 Time Travel retention and commands are documented at [Cloudflare D1 Time Travel](https://developers.cloudflare.com/d1/reference/time-travel/); exports are documented in [D1 CLI commands](https://developers.cloudflare.com/d1/cli-commands/).
