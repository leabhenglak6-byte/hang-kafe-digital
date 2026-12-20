import { Hono } from "hono";
import { cors } from "hono/cors";
import { createAuth } from "./auth";
import catalog from "./catalog";
import type { Env } from "./types";

const app = new Hono<{ Bindings: Env }>();

app.use("/*", cors({
  origin: (origin, c) => {
    const allowed = ["http://localhost:8081", "http://localhost:8082", "http://localhost:19006", c.env.APP_ORIGIN];
    return allowed.includes(origin) || origin.startsWith("exp://") ? origin : undefined;
  },
  allowHeaders: ["Content-Type", "Authorization", "Cookie", "X-Requested-With"],
  allowMethods: ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
  exposeHeaders: ["Set-Cookie", "Set-Auth-Token"],
  credentials: true,
}));

app.get("/health", (c) => c.json({ ok: true, service: "hang-kafe-auth" }));

app.get("/api/profile", async (c) => {
  const auth = createAuth(c.env);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session) return c.json({ error: "Unauthorized" }, 401);
  return c.json({ user: session.user });
});

// Administrative changes require an existing owner session. Public signup cannot
// set `role`: Better Auth marks the field input:false and defaults it to `user`.
app.post("/api/admin/users/:userId/role", async (c) => {
  const auth = createAuth(c.env);
  const session = await auth.api.getSession({ headers: c.req.raw.headers });
  if (!session || session.user.role !== "owner") return c.json({ error: "Forbidden" }, 403);

  const body = await c.req.json<{ role?: string }>().catch((): { role?: string } => ({}));
  const allowedRoles = ["owner", "manager", "cashier", "user"];
  if (!body.role || !allowedRoles.includes(body.role)) return c.json({ error: "Invalid role" }, 400);
  if (session.user.id === c.req.param("userId")) return c.json({ error: "Owners cannot change their own role" }, 400);

  const result = await c.env.DB.prepare("UPDATE user SET role = ?, updatedAt = ? WHERE id = ?")
    .bind(body.role, new Date().toISOString(), c.req.param("userId")).run();
  if (!result.meta.changes) return c.json({ error: "User not found" }, 404);
  return c.json({ ok: true });
});

app.route("/api", catalog);

app.all("/api/auth/*", (c) => createAuth(c.env).handler(c.req.raw));

export default app;
