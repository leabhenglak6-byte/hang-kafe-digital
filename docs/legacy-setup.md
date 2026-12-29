# Hang Kafe Digital — Café POS Foundation

An Expo/React Native TypeScript client and Cloudflare Worker API for authentication and café catalog management. Authentication and catalog data use the existing Cloudflare D1 database.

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

## Catalog schema and APIs

The existing D1 binding `DB` is reused. Migration `0002_catalog.sql` creates categories, revenue groups, products, product variants, modifier groups, modifier options, and product-to-modifier-group assignments. Foreign keys protect category assignments, set deleted revenue groups to null, and cascade catalog child records. Price and selection constraints are enforced in SQL and request validation.

Catalog management endpoints require a Better Auth session token and an `owner` or `manager` role. The Worker enables Better Auth's bearer plugin for these custom API requests. The client stores the token in SecureStore on native devices and browser local storage on web. The current schema has no shop or shop-membership records, so authorization is role-based; add shop IDs and memberships before running multiple shops in one database. The mobile catalog interface is available from the signed-in dashboard under **Manage catalog** for owner/manager accounts. It supports category, revenue-group, and modifier-group creation; product creation with multiple named sizes and prices and optional group assignments; availability changes; and catalog listings.

New signups default to `user`. Bootstrap the first owner from the Cloudflare D1 console after verifying the intended account email:

```sql
UPDATE user SET role = 'owner' WHERE email = 'YOUR_VERIFIED_OWNER_EMAIL';
```

For later role changes, use the authenticated owner-only `/api/admin/users/:userId/role` endpoint.

Endpoints:

- Categories and revenue groups: `GET`, `POST`, `PUT /:id`, and `DELETE /:id` under `/api/categories` and `/api/revenue-groups`.
- Products: `GET /api/products`, `GET /api/products/:id`, `POST /api/products`, `PUT /api/products/:id`, and `DELETE /api/products/:id`.
- Variants: `POST /api/products/:id/variants`, `PUT /api/variants/:id`, `DELETE /api/variants/:id`.
- Modifiers: `GET`/`POST /api/modifier-groups`, `PUT`/`DELETE /api/modifier-groups/:id`, `POST /api/modifier-groups/:id/options`, `PUT`/`DELETE /api/modifier-options/:id`, and `PUT /api/products/:id/modifier-groups` to assign groups.

Product, variant, and option deletion uses availability flags so catalog references and potential historical order links remain intact. Referenced categories, revenue groups, and modifier groups are archived instead of physically removed. Product creation and modifier assignments use D1 batch transactions; product updates can include variant inserts and modifier-group assignments in the same transaction. SKU uniqueness and non-negative prices are enforced by SQLite.

Apply the migration from the `worker` directory:

```sh
npm run migrate:local
npm run migrate:remote
```

Equivalent Wrangler commands from the repository root:

```sh
npx wrangler d1 migrations apply hang-kafe-auth --local --config worker/wrangler.jsonc
npx wrangler d1 migrations apply hang-kafe-auth --remote --config worker/wrangler.jsonc
```

The remote command requires a Cloudflare API token with account-scoped D1 Edit access. Do not put the token in source files or command history; supply it through `CLOUDFLARE_API_TOKEN` in the deployment environment.

## Local development (optional)

Local API development is optional. Copy `worker/.dev.vars.example` to the ignored `worker/.dev.vars`, set a random development-only secret, apply local D1 migrations with `npm run migrate:local`, and start the Worker using `npm run dev:worker`. Never put production secrets in local files or commit them.
