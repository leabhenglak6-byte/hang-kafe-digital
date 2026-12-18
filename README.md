# Hang Kafe Digital — Authentication Foundation

An Expo/React Native TypeScript client and a Cloudflare Worker authentication API. Authentication data is stored in its own Cloudflare D1 database. POS features and data are out of scope.

The production API is configured at `https://hang-kafe-auth.apihangkafedigitalcom.workers.dev`. The Worker and D1 database are deployed online. The `/health` endpoint has been verified on this hostname.

## Run the mobile client

1. Install Node.js LTS and npm.
2. From the project root, run `npm install`.
3. Run `npm start` and open the project in Expo Go. The app uses the online API by default; a local Worker is not required.

## GitHub and Cloudflare

The project includes `.github/workflows/deploy-worker.yml`. Pushing changes to the `main` branch automatically applies pending remote D1 migrations and deploys the Worker. You can also run the workflow manually from GitHub Actions.

1. Create a private GitHub repository and push the project to its `main` branch. Do not upload `.env*`, `worker/.dev.vars`, `.wrangler*`, or secrets.
2. In GitHub repository **Settings → Environments**, create or select the `CLOUDFLARE_API_TOKEN` environment. Add secret `CLOUDFLARE_API_TOKEN` and variable `CLOUDFLARE_ACCOUNT_ID` there (use the account ID shown in your Cloudflare dashboard URL).
3. Push changes to `main` to deploy automatically, or run **Deploy auth Worker** manually from GitHub **Actions**.
4. Keep `BETTER_AUTH_SECRET` in Cloudflare Worker secrets. It is already configured there and is not needed in GitHub.

GitHub stores the source and deploys the Worker through the automatic or manual workflow. Cloudflare hosts the authentication API and database. Expo Go runs the mobile client; distributing a standalone iOS app requires a separate Expo Application Services build.

## Database and authentication

The remote D1 database `hang-kafe-auth` is separate from future POS business data. Its Better Auth schema is managed by SQL migrations in `worker/migrations/`. The GitHub workflow applies pending migrations before it deploys the Worker.

Public signup always creates the `user` role. The server owns role assignment; only an authenticated owner can promote another user. Roles are `owner`, `manager`, `cashier`, and `user`.

Better Auth handles registration, password login, logout, persistent sessions, profile access, and password changes. Forgot-password UI is present, but email delivery is not configured; add an email provider and secrets before enabling reset email delivery.

## Local development (optional)

Local API development is optional. Copy `worker/.dev.vars.example` to the ignored `worker/.dev.vars`, set a random development-only secret, apply local D1 migrations with `npm run migrate:local`, and start the Worker using `npm run dev:worker`. Never put production secrets in local files or commit them.
