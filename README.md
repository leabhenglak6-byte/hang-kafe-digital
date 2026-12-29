# Hang Kafe POS

Phase 1 establishes a TypeScript monorepo foundation for a multi-tenant cross-platform POS platform (Web, Android, iOS). The existing café mobile app and its D1-backed Worker remain in place as a separate legacy integration while the new Supabase-backed platform is built incrementally.

## Workspace

| Path | Purpose |
| --- | --- |
| `apps/web` | Next.js 16 + React 19 web foundation consuming `@pos/shared`, `@pos/ui`, `@pos/validation`, `@pos/sync`, and `@pos/database` |
| `mobile` | Existing Expo / React Native app for Android and iOS (consumes shared locale guard from `packages/shared`) |
| `packages/shared` | Integer USD/KHR arithmetic, conversion & KHR rounding, order totals, split-tender cash settlement, RBAC permissions, receipt numbers, IDs/idempotency keys, and EN/KM core dictionary |
| `packages/database` | Multi-tenant TypeScript entity contracts and platform-neutral `PosLocalDatabase` adapter interface (for future Dexie.js and SQLite drivers) |
| `packages/validation` | Zero-dependency runtime validators for primitives, business/branch creation, products, staff invites, and sync envelopes |
| `packages/sync` | Pure offline sync state machine: unique enqueue/deduplication, recovery, bounded exponential backoff with jitter, conflict resolution strategies, and queue health summary |
| `packages/ui` | Platform-neutral Hang Kafe design tokens (brand palette, semantic status colors, spacing, radii, touch targets, Khmer-aware typography) |
| `workers/api` | Cloudflare Worker foundation with CORS, `X-Request-Id`, `GET /health`, and `GET /api/v1/meta` |
| `supabase` | Reserved PostgreSQL migrations (`migrations/`) and `seed.sql` for Phase 2 |
| `worker` | Existing legacy D1 Worker (see [docs/legacy-setup.md](docs/legacy-setup.md)) |

## Development

Use Node.js 22.18+ and npm.

```sh
npm ci
npm test
npm run typecheck
npm run build --workspace @pos/web
npm run dev:web
npm run dev:api
npm start
```

## Phase 1 boundaries

- Money uses integer USD cents and whole KHR riel — never floating-point arithmetic.
- Database contracts define shapes and storage adapter interfaces only; no mock database or fake checkout is shipped.
- `workers/api` exposes liveness (`GET /health`) and static configuration metadata (`GET /api/v1/meta`) only.
- Supabase PostgreSQL schema, RLS policies, Auth, Cloudflare R2, IndexedDB/Dexie.js, SQLite persistence, and synchronization transport arrive in Phase 2+.

## Verification

- `npm test` runs Node unit tests across `packages/*` and `workers/api`.
- `npm run typecheck` checks all 8 workspaces (`mobile`, `@pos/web`, `@pos/database`, `@pos/shared`, `@pos/sync`, `@pos/ui`, `@pos/validation`, `@pos/api`).
- `npm run build --workspace @pos/web` verifies Next.js production compilation.
- `npx expo export --platform all` in `mobile` verifies Android & iOS bundling (native runtime behavior and installation require a device or simulator).
