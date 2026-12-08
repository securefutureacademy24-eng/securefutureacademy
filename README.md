# Secure Future Academy portal deployment

This repository deploys the attendance portal UI to the existing Cloudflare Pages project `securefutureacademy`. A push to `main` builds `site/index.html` and deploys it to `https://securefutureacademy.pages.dev` with Wrangler.

## One-time Cloudflare setup

The Pages project was created with Direct Upload, so it cannot be converted to Cloudflare's Git integration. GitHub Actions performs the Pages deployment instead.

1. In Cloudflare Pages, open **securefutureacademy → Settings → Functions → Service bindings**.
2. For the **Production** environment, add a service binding named `SFA_BACKEND` targeting the existing Worker `sfa-attendance-test`.
3. Save the binding and redeploy once. The Pages `_worker.js` forwards `/portal/api/*` requests to that Worker. The Worker already owns the D1 binding `DB` for database `sfa-attendance`; the Pages site does not receive direct database access.
4. In Cloudflare, create an API token with only **Account → Cloudflare Pages → Edit** permission for this account. Do not put the token in source code.
5. In this GitHub repository, open **Settings → Secrets and variables → Actions** and add:
   - `CLOUDFLARE_API_TOKEN`: the scoped token
   - `CLOUDFLARE_ACCOUNT_ID`: this Cloudflare account's ID
6. Push to `main`. The `Deploy Pages` workflow builds and deploys the project. A manual run is also available under **Actions**.

The service binding is the database connection path: Pages receives the HTTP request and passes it to the authenticated attendance Worker, which reads and writes the existing D1 database. No roster, database export, student contact data, or provider credentials are stored in this repository.

## Local build

Requires Node.js 20 or newer:

```sh
node scripts/build-pages.mjs
```

The deployable output is generated in `dist/`. Do not edit generated files there; edit `site/index.html` and rebuild.

## Database schema notes

`database/migrations/0001-portal-auth.sql` and `0002-portal-data.sql` document the portal's added auth/audit tables. The active Worker also initializes the notification and phone-queue tables when needed. These files are not automatically run against production by the Pages workflow. The existing D1 database and data are retained.
