"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import type { Session } from "@supabase/supabase-js";
import {
  DEFAULT_KHR_PER_USD,
  ROLE_PERMISSIONS,
  tShared,
  type Currency,
  type Locale,
  type UserRole,
} from "@pos/shared";
import {
  validateBranchCode,
  validateCreateBusiness,
  validateEmail,
  validatePassword,
} from "@pos/validation";
import { getSupabaseBrowserClient, isSupabaseConfigured } from "../lib/supabase";
import { PosWorkspace, type BranchRow, type MembershipRow } from "./pos-workspace";

type AuthMode = "login" | "register" | "forgot";

const COPY = {
  signIn: { en: "Sign In", km: "ចូលគណនី" },
  register: { en: "Create Account", km: "បង្កើតគណនី" },
  forgot: { en: "Reset Password", km: "កំណត់ពាក្យសម្ងាត់ឡើងវិញ" },
  email: { en: "Email Address", km: "អាសយដ្ឋានអ៊ីមែល" },
  password: { en: "Password", km: "ពាក្យសម្ងាត់" },
  confirmPassword: { en: "Confirm Password", km: "បញ្ជាក់ពាក្យសម្ងាត់" },
  fullName: { en: "Full Name", km: "ឈ្មោះពេញ" },
  signOut: { en: "Sign Out", km: "ចាកចេញ" },
  createBusiness: { en: "Create Business & Branch", km: "បង្កើតអាជីវកម្ម និងសាខា" },
  dashboardTitle: { en: "Business Workspace", km: "ផ្ទាំងគ្រប់គ្រងអាជីវកម្ម" },
  welcomeSub: {
    en: "Sign in to manage branches, products, inventory, and sales.",
    km: "ចូលគណនីដើម្បីគ្រប់គ្រងសាខា ផលិតផល ស្តុក និងការលក់។",
  },
} as const;

function formatError(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message;
  if (err && typeof err === "object") {
    const rec = err as { message?: unknown; code?: unknown; details?: unknown; hint?: unknown };
    const parts = [
      typeof rec.message === "string" ? rec.message : "",
      typeof rec.code === "string" ? `(${rec.code})` : "",
      typeof rec.hint === "string" ? `Hint: ${rec.hint}` : "",
    ].filter(Boolean);
    if (parts.length > 0) return parts.join(" ");
  }
  return fallback;
}

export function AuthPortal({ initialMode = "login" }: { initialMode?: AuthMode }) {
  const configured = isSupabaseConfigured();
  const [locale, setLocale] = useState<Locale>("en");
  const [mode, setMode] = useState<AuthMode>(initialMode);
  const [session, setSession] = useState<Session | null>(null);
  const [loadingSession, setLoadingSession] = useState(configured);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  // Auth form fields
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  // Tenant state
  const [memberships, setMemberships] = useState<MembershipRow[]>([]);
  const [activeBusinessId, setActiveBusinessId] = useState<string | null>(null);
  const [branches, setBranches] = useState<BranchRow[]>([]);
  const [loadingTenant, setLoadingTenant] = useState(false);

  // Create business onboarding form
  const [bizName, setBizName] = useState("");
  const [bizSlug, setBizSlug] = useState("");
  const [bizCurrency, setBizCurrency] = useState<Currency>("USD");
  const [bizRate, setBizRate] = useState(String(DEFAULT_KHR_PER_USD));
  const [branchName, setBranchName] = useState("Main Branch");
  const [branchCode, setBranchCode] = useState("MAIN");

  // Add branch form
  const [newBranchName, setNewBranchName] = useState("");
  const [newBranchCode, setNewBranchCode] = useState("");

  const activeMembership =
    memberships.find((m) => m.business_id === activeBusinessId) ?? memberships[0] ?? null;

  const loadTenantData = async (userId: string) => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setLoadingTenant(true);
    try {
      const { data, error: memError } = await supabase
        .from("memberships")
        .select(
          "id, business_id, role, display_name, email, businesses (id, name, slug, default_currency, default_locale, exchange_rate_khr_per_usd, tax_rate_bps, plan, subscription_status)",
        )
        .eq("user_id", userId)
        .eq("is_active", true);

      if (memError) throw memError;

      const rows = (data ?? []) as unknown as MembershipRow[];
      setMemberships(rows);
      const nextBusinessId = rows[0]?.business_id ?? null;
      setActiveBusinessId((prev) =>
        prev && rows.some((r) => r.business_id === prev) ? prev : nextBusinessId,
      );
    } catch (err) {
      setError(formatError(err, "Failed to load business memberships."));
    } finally {
      setLoadingTenant(false);
    }
  };

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;

    supabase.auth
      .getSession()
      .then(({ data }) => {
        setSession(data.session);
        if (data.session?.user.id) {
          void loadTenantData(data.session.user.id);
        }
      })
      .finally(() => setLoadingSession(false));

    const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      if (nextSession?.user.id) {
        void loadTenantData(nextSession.user.id);
      } else {
        setMemberships([]);
        setBranches([]);
        setActiveBusinessId(null);
      }
    });

    return () => {
      listener.subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeMembership?.business_id) {
      setBranches([]);
      return;
    }
    supabase
      .from("branches")
      .select("id, business_id, code, name, timezone, is_active")
      .eq("business_id", activeMembership.business_id)
      .order("created_at", { ascending: true })
      .then(({ data, error: branchErr }) => {
        if (branchErr) {
          setError(branchErr.message);
          return;
        }
        setBranches((data ?? []) as BranchRow[]);
      });
  }, [activeMembership?.business_id]);

  const handleAuthSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");

    const supabase = getSupabaseBrowserClient();
    if (!supabase) {
      setError(
        "Supabase is not configured yet. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY to apps/web/.env.local.",
      );
      return;
    }

    let validEmail: string;
    try {
      validEmail = validateEmail(email);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Enter a valid email address.");
      return;
    }

    setBusy(true);
    try {
      if (mode === "forgot") {
        const { error: resetErr } = await supabase.auth.resetPasswordForEmail(validEmail);
        if (resetErr) throw resetErr;
        setNotice("Password reset link sent. Check your email inbox.");
        return;
      }

      try {
        validatePassword(password, 10);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Password must be at least 10 characters.");
        return;
      }

      if (mode === "register") {
        if (fullName.trim().length < 2) {
          setError("Enter your full name.");
          return;
        }
        if (password !== confirmPassword) {
          setError("Passwords do not match.");
          return;
        }
        const { data, error: signUpErr } = await supabase.auth.signUp({
          email: validEmail,
          password,
          options: { data: { full_name: fullName.trim() } },
        });
        if (signUpErr) throw signUpErr;
        if (data.session) {
          setNotice("Account created and signed in.");
        } else {
          setNotice("Account created. Check your email to confirm your address before signing in.");
          setMode("login");
        }
        return;
      }

      const { error: signInErr } = await supabase.auth.signInWithPassword({
        email: validEmail,
        password,
      });
      if (signInErr) throw signInErr;
    } catch (err) {
      setError(formatError(err, "Authentication failed."));
    } finally {
      setBusy(false);
    }
  };

  const handleCreateBusiness = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");

    const supabase = getSupabaseBrowserClient();
    if (!supabase || !session?.user.id) return;

    const parsed = validateCreateBusiness({
      name: bizName,
      slug: bizSlug,
      defaultCurrency: bizCurrency,
      defaultLocale: locale,
      exchangeRateKhrPerUsd: Number.parseInt(bizRate, 10),
      taxRateBps: 0,
    });
    if (!parsed.ok) {
      setError(Object.values(parsed.errors).join(" · "));
      return;
    }

    let validCode: string;
    try {
      validCode = validateBranchCode(branchCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid branch code.");
      return;
    }

    setBusy(true);
    try {
      const { error: rpcErr } = await supabase.rpc("create_business_with_branch", {
        p_name: parsed.data.name,
        p_slug: parsed.data.slug,
        p_default_currency: parsed.data.defaultCurrency,
        p_default_locale: parsed.data.defaultLocale,
        p_exchange_rate: parsed.data.exchangeRateKhrPerUsd,
        p_tax_rate_bps: parsed.data.taxRateBps,
        p_branch_name: branchName.trim() || "Main Branch",
        p_branch_code: validCode,
      });
      if (rpcErr) throw rpcErr;
      setNotice("Business and main branch created.");
      await loadTenantData(session.user.id);
    } catch (err) {
      setError(formatError(err, "Could not create business."));
    } finally {
      setBusy(false);
    }
  };

  const handleAddBranch = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const supabase = getSupabaseBrowserClient();
    if (!supabase || !activeMembership?.business_id) return;

    let validCode: string;
    try {
      validCode = validateBranchCode(newBranchCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Invalid branch code.");
      return;
    }
    if (newBranchName.trim().length < 2) {
      setError("Enter a branch name.");
      return;
    }

    setBusy(true);
    try {
      const { data, error: insertErr } = await supabase
        .from("branches")
        .insert({
          business_id: activeMembership.business_id,
          name: newBranchName.trim(),
          code: validCode,
        })
        .select("id, business_id, code, name, timezone, is_active")
        .single();
      if (insertErr) throw insertErr;
      setBranches((prev) => [...prev, data as BranchRow]);
      setNewBranchName("");
      setNewBranchCode("");
      setNotice("Branch added.");
    } catch (err) {
      setError(formatError(err, "Could not add branch."));
    } finally {
      setBusy(false);
    }
  };

  const handleSignOut = async () => {
    const supabase = getSupabaseBrowserClient();
    if (!supabase) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await supabase.auth.signOut();
    } finally {
      setBusy(false);
    }
  };

  const topBar = (
    <header>
      <div>
        <p className="eyebrow">HANG KAFE DIGITAL · POS SAAS</p>
        <h1>{tShared("app.name", locale)}</h1>
        <p className="subtitle">{tShared("app.tagline", locale)}</p>
      </div>
      <div className="topActions">
        <Link href="/foundation" className="ghostLink">
          Phase 1 Calculator
        </Link>
        <div className="localeToggle" role="group" aria-label={tShared("common.language", locale)}>
          <button type="button" aria-pressed={locale === "en"} onClick={() => setLocale("en")}>
            EN
          </button>
          <button type="button" aria-pressed={locale === "km"} onClick={() => setLocale("km")}>
            ខ្មែរ
          </button>
        </div>
      </div>
    </header>
  );

  // Signed-in view with full POS control dashboard
  if (session && activeMembership && !loadingTenant) {
    return (
      <PosWorkspace
        session={session}
        membership={activeMembership}
        branches={branches}
        locale={locale}
        setLocale={setLocale}
        onBranchAdded={(branch) => setBranches((prev) => [...prev, branch])}
        onSignOut={handleSignOut}
        onBusinessUpdated={() => loadTenantData(session.user.id)}
      />
    );
  }

  // Signed-in onboarding / loading view
  if (session) {
    return (
      <main>
        {topBar}
        <div className="sessionBar">
          <div>
            <strong>{session.user.email}</strong>
            {activeMembership && (
              <span className="badge" style={{ marginLeft: 8 }}>
                {activeMembership.role}
              </span>
            )}
          </div>
          <button type="button" className="secondaryBtn" disabled={busy} onClick={handleSignOut}>
            {COPY.signOut[locale]}
          </button>
        </div>

        {error && <p className="alert error">{error}</p>}
        {notice && <p className="alert ok">{notice}</p>}

        {loadingTenant ? (
          <section className="card">
            <p className="subtitle">Loading your businesses...</p>
          </section>
        ) : !activeMembership ? (
          <section className="card authCard">
            <h2>{COPY.createBusiness[locale]}</h2>
            <p className="subtitle" style={{ marginBottom: 18 }}>
              Create your first multi-tenant business and main branch in Supabase PostgreSQL.
            </p>
            <form onSubmit={handleCreateBusiness}>
              <div className="fieldRow">
                <label htmlFor="bizName">Business Name</label>
                <input
                  id="bizName"
                  required
                  value={bizName}
                  placeholder="Hang Kafe BKK1"
                  onChange={(event) => {
                    const value = event.target.value;
                    setBizName(value);
                    if (!bizSlug) {
                      setBizSlug(
                        value
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, "-")
                          .replace(/^-|-$/g, ""),
                      );
                    }
                  }}
                />
              </div>
              <div className="fieldRow">
                <label htmlFor="bizSlug">Business Slug</label>
                <input
                  id="bizSlug"
                  required
                  value={bizSlug}
                  placeholder="hang-kafe-bkk1"
                  onChange={(event) => setBizSlug(event.target.value.toLowerCase())}
                />
              </div>
              <div className="twoCol">
                <div className="fieldRow">
                  <label htmlFor="bizCurrency">Default Currency</label>
                  <select
                    id="bizCurrency"
                    value={bizCurrency}
                    onChange={(event) => setBizCurrency(event.target.value as Currency)}
                  >
                    <option value="USD">USD</option>
                    <option value="KHR">KHR</option>
                  </select>
                </div>
                <div className="fieldRow">
                  <label htmlFor="bizRate">KHR per 1 USD</label>
                  <input
                    id="bizRate"
                    type="number"
                    min={100}
                    value={bizRate}
                    onChange={(event) => setBizRate(event.target.value)}
                  />
                </div>
              </div>
              <div className="twoCol">
                <div className="fieldRow">
                  <label htmlFor="branchName">First Branch Name</label>
                  <input
                    id="branchName"
                    required
                    value={branchName}
                    onChange={(event) => setBranchName(event.target.value)}
                  />
                </div>
                <div className="fieldRow">
                  <label htmlFor="branchCode">Branch Code (2–6 chars)</label>
                  <input
                    id="branchCode"
                    required
                    maxLength={6}
                    value={branchCode}
                    onChange={(event) => setBranchCode(event.target.value.toUpperCase())}
                  />
                </div>
              </div>
              <button type="submit" className="primaryBtn" disabled={busy}>
                {busy ? "Creating..." : COPY.createBusiness[locale]}
              </button>
            </form>
          </section>
        ) : (
          <>
            <div className="grid">
              <section className="card">
                <h2>{COPY.dashboardTitle[locale]}</h2>
                <div className="metricRow">
                  <span>Business</span>
                  <strong>{activeMembership.businesses?.name ?? activeMembership.business_id}</strong>
                </div>
                <div className="metricRow">
                  <span>Slug</span>
                  <code>{activeMembership.businesses?.slug}</code>
                </div>
                <div className="metricRow">
                  <span>Default Currency</span>
                  <strong>{activeMembership.businesses?.default_currency}</strong>
                </div>
                <div className="metricRow">
                  <span>Exchange Rate</span>
                  <strong>
                    1 USD = {activeMembership.businesses?.exchange_rate_khr_per_usd} KHR
                  </strong>
                </div>
                <div className="metricRow">
                  <span>Plan</span>
                  <span className="badge ok">
                    {activeMembership.businesses?.plan} ·{" "}
                    {activeMembership.businesses?.subscription_status}
                  </span>
                </div>
                <div className="metricRow">
                  <span>Permissions</span>
                  <span>{ROLE_PERMISSIONS[activeMembership.role].length} granted</span>
                </div>
              </section>

              <section className="card">
                <h2>Branches ({branches.length})</h2>
                {branches.length === 0 ? (
                  <p className="subtitle">No branches yet.</p>
                ) : (
                  branches.map((branch) => (
                    <div key={branch.id} className="metricRow">
                      <span>
                        <strong>{branch.name}</strong>{" "}
                        <span className="badge">{branch.code}</span>
                      </span>
                      <span>{branch.timezone}</span>
                    </div>
                  ))
                )}

                {(activeMembership.role === "owner" || activeMembership.role === "manager") && (
                  <form onSubmit={handleAddBranch} style={{ marginTop: 18 }}>
                    <div className="twoCol">
                      <div className="fieldRow">
                        <label htmlFor="newBranchName">New Branch Name</label>
                        <input
                          id="newBranchName"
                          value={newBranchName}
                          placeholder="Siem Reap"
                          onChange={(event) => setNewBranchName(event.target.value)}
                        />
                      </div>
                      <div className="fieldRow">
                        <label htmlFor="newBranchCode">Code</label>
                        <input
                          id="newBranchCode"
                          maxLength={6}
                          value={newBranchCode}
                          placeholder="SR01"
                          onChange={(event) => setNewBranchCode(event.target.value.toUpperCase())}
                        />
                      </div>
                    </div>
                    <button type="submit" className="secondaryBtn" disabled={busy}>
                      Add Branch
                    </button>
                  </form>
                )}
              </section>
            </div>
          </>
        )}
      </main>
    );
  }

  // Signed-out Login / Register / Forgot Password view
  return (
    <main>
      {topBar}
      <div className="authShell">
        <section className="authHero">
          <p className="eyebrow">MULTI-TENANT SAAS POS</p>
          <h2>{mode === "register" ? COPY.register[locale] : COPY.signIn[locale]}</h2>
          <p className="subtitle">{COPY.welcomeSub[locale]}</p>
          <ul className="featureList">
            <li>Supabase PostgreSQL + Row Level Security</li>
            <li>Multiple businesses &amp; branches per account</li>
            <li>USD &amp; KHR integer pricing with split tender</li>
            <li>English &amp; Khmer interface</li>
          </ul>
        </section>

        <section className="card authCard">
          <div className="authTabs" role="tablist">
            <button
              type="button"
              role="tab"
              aria-selected={mode === "login"}
              className={mode === "login" ? "active" : ""}
              onClick={() => {
                setMode("login");
                setError("");
                setNotice("");
              }}
            >
              {COPY.signIn[locale]}
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === "register"}
              className={mode === "register" ? "active" : ""}
              onClick={() => {
                setMode("register");
                setError("");
                setNotice("");
              }}
            >
              {COPY.register[locale]}
            </button>
          </div>

          {!configured && (
            <div className="alert warn">
              <strong>Supabase setup required:</strong> Copy{" "}
              <code>apps/web/.env.example</code> to <code>apps/web/.env.local</code>, add your real{" "}
              <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_ANON_KEY</code>,
              apply <code>supabase/migrations/0001_phase2_core.sql</code>, and restart{" "}
              <code>npm run dev:web</code>. No fake login is enabled.
            </div>
          )}

          {error && <p className="alert error">{error}</p>}
          {notice && <p className="alert ok">{notice}</p>}

          {loadingSession ? (
            <p className="subtitle">Checking session...</p>
          ) : (
            <form onSubmit={handleAuthSubmit}>
              {mode === "register" && (
                <div className="fieldRow">
                  <label htmlFor="fullName">{COPY.fullName[locale]}</label>
                  <input
                    id="fullName"
                    type="text"
                    required
                    value={fullName}
                    placeholder="Sokha Chan"
                    onChange={(event) => setFullName(event.target.value)}
                  />
                </div>
              )}

              <div className="fieldRow">
                <label htmlFor="email">{COPY.email[locale]}</label>
                <input
                  id="email"
                  type="email"
                  required
                  value={email}
                  placeholder="owner@hangkafe.com"
                  onChange={(event) => setEmail(event.target.value)}
                />
              </div>

              {mode !== "forgot" && (
                <div className="fieldRow">
                  <label htmlFor="password">{COPY.password[locale]}</label>
                  <input
                    id="password"
                    type="password"
                    required
                    minLength={10}
                    value={password}
                    placeholder="At least 10 characters"
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </div>
              )}

              {mode === "register" && (
                <div className="fieldRow">
                  <label htmlFor="confirmPassword">{COPY.confirmPassword[locale]}</label>
                  <input
                    id="confirmPassword"
                    type="password"
                    required
                    minLength={10}
                    value={confirmPassword}
                    placeholder="Re-enter your password"
                    onChange={(event) => setConfirmPassword(event.target.value)}
                  />
                </div>
              )}

              <button type="submit" className="primaryBtn" disabled={busy || !configured}>
                {busy
                  ? "Please wait..."
                  : mode === "register"
                    ? COPY.register[locale]
                    : mode === "forgot"
                      ? COPY.forgot[locale]
                      : COPY.signIn[locale]}
              </button>

              <div className="authFooterLinks">
                {mode === "login" ? (
                  <button
                    type="button"
                    className="linkBtn"
                    onClick={() => {
                      setMode("forgot");
                      setError("");
                      setNotice("");
                    }}
                  >
                    Forgot password?
                  </button>
                ) : mode === "forgot" ? (
                  <button
                    type="button"
                    className="linkBtn"
                    onClick={() => {
                      setMode("login");
                      setError("");
                      setNotice("");
                    }}
                  >
                    Back to Sign In
                  </button>
                ) : null}
              </div>
            </form>
          )}
        </section>
      </div>
    </main>
  );
}
