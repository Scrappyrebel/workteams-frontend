"use client";
import { PublicUpdateScope } from "../../components/RidgefrontUpdate";

import Link from "next/link";
import { PublicLangProvider, LangSwitch, usePublicLang } from "../../components/PublicLang";
import { WORKTEAMS_PUBLIC_REGISTRATION_OPEN } from "../../lib/public-preview-release.mjs";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "../../lib/supabase";
import { friendlyAuthErrorMessage } from "../../lib/auth-errors";
import { getSession } from "../../lib/session";
import { TIERS } from "../../lib/tiers";
import { getTierPrices } from "../../lib/product";

function EnrollmentSignupPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(false);
  // A tier picked on the home page's pricing section arrives as
  // ?tier=<key> (Wendy, 2026-11-06: buying starts from the homepage).
  // It is remembered on this device so the Plans page can have that
  // plan's subscribe button ready after the company is created.
  const [pickedTier, setPickedTier] = useState(null);
  const [pickedPrice, setPickedPrice] = useState(null);

  useEffect(() => {
    try {
      const key = new URLSearchParams(window.location.search).get("tier");
      if (key && TIERS[key]) {
        setPickedTier(key);
        localStorage.setItem("workteams:chosen-tier", key);
        getTierPrices().then((p) => setPickedPrice(p?.[key] ?? null));
      }
    } catch { /* no pick — plain signup */ }
  }, []);

  async function signUpPassword(e) {
    e.preventDefault();
    setError("");
    setNotice("");
    setLoading(true);
    try {
      const { error } = await supabase().auth.signUp({
        email: email.trim().toLowerCase(),
        password,
      });
      if (error) throw error;
      const session = await getSession();
      if (session) {
        router.replace("/app");
      } else {
        setNotice(
          "Account created. Check your email to confirm it, then sign in."
        );
      }
    } catch (err) {
      setError(friendlyAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="site-shell" style={{ maxWidth: 520 }}>
      <Link href="/" className="back-link">← Back to home</Link>
      <section className="panel" style={{ padding: 30 }}>
        <p className="eyebrow">SIGN UP</p>
        <h2>Create your account.</h2>
        {pickedTier && TIERS[pickedTier] && (
          <p style={successStyle}>
            You picked <strong>{TIERS[pickedTier].name}</strong>
            {pickedPrice ? <> — ${pickedPrice}/month</> : ""}. Create your company
            first, and the Plans page will have this plan ready for you.
          </p>
        )}

        <form onSubmit={signUpPassword}>
          <label style={labelStyle} htmlFor="su-email">Work email</label>
          <input
            id="su-email"
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@yourcompany.com"
            style={inputStyle}
          />
          <label style={labelStyle} htmlFor="su-pass">Choose a password</label>
          <div style={{ position: "relative" }}>
            <input
              id="su-pass"
              type={showPassword ? "text" : "password"}
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="At least 6 characters"
              style={{ ...inputStyle, paddingRight: 44 }}
            />
            <button type="button" onClick={() => setShowPassword((v) => !v)} aria-label={showPassword ? "Hide password" : "Show password"} title={showPassword ? "Hide password" : "Show password"} style={{ position: "absolute", right: 6, top: "50%", transform: "translateY(-50%)", background: "none", border: "none", padding: 6, cursor: "pointer", color: "#666", display: "flex", alignItems: "center", justifyContent: "center" }}>
              {showPassword ? (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M9.88 9.88a3 3 0 1 0 4.24 4.24"/><path d="M10.73 5.08A10.43 10.43 0 0 1 12 5c7 0 10 7 10 7a13.16 13.16 0 0 1-1.67 2.68"/><path d="M6.61 6.61A13.53 13.53 0 0 0 2 12s3.5 7 10 7a9.74 9.74 0 0 0 5.39-1.61"/><line x1="2" y1="2" x2="22" y2="22"/></svg>
              ) : (
                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M2 12s3.5 7 10 7 10-7 10-7-3.5-7-10-7-10 7-10 7Z"/><circle cx="12" cy="12" r="3"/></svg>
              )}
            </button>
          </div>
          {notice && <p style={successStyle}>{notice}</p>}
          {error && <p style={errorStyle}>{error}</p>}
          <button type="submit" disabled={loading} style={buttonStyle}>
            {loading ? "Creating…" : "Create account"}
          </button>
          <p style={{ marginTop: 12, fontSize: "0.85rem", color: "var(--muted)" }}>
            By signing up you agree to our{" "}
            <Link href="/terms" style={linkStyle}>Terms</Link> and{" "}
            <Link href="/privacy" style={linkStyle}>Privacy Policy</Link>.
          </p>
          <p style={{ marginTop: 14, fontSize: "0.95rem" }}>
            Already have one?{" "}
            <Link href="/login" style={{ color: "var(--brand)", fontWeight: 700 }}>
              Sign in
            </Link>
          </p>
        </form>
      </section>
    </main>
  );
}

const inputStyle = {
  width: "100%",
  padding: "12px 14px",
  borderRadius: 12,
  border: "1px solid var(--line)",
  fontSize: "1rem",
  marginBottom: 14,
};

const labelStyle = { display: "block", fontWeight: 700, marginBottom: 8 };

const buttonStyle = {
  width: "100%",
  padding: "13px",
  borderRadius: 999,
  border: "none",
  background: "var(--brand)",
  color: "#fff",
  fontWeight: 800,
  fontSize: "1rem",
  cursor: "pointer",
};

const errorStyle = { color: "#b3261e", fontWeight: 700 };

// Success wears the app's success palette (globals.css --success-ink on
// --success-soft — the .status-pill recipe), never the error treatment.
const successStyle = {
  color: "var(--success-ink)",
  background: "var(--success-soft)",
  fontWeight: 700,
  borderRadius: 12,
  padding: "10px 14px",
};

const linkStyle = {
  color: "var(--brand)",
  fontWeight: 700,
  textDecoration: "underline",
};

function PreviewNotice() {
  const { t } = usePublicLang();
  return (
    <main className="wt2-m-site" style={{ minHeight: "100vh", padding: 24 }}>
      <PublicUpdateScope appId="workteams" />
      <div style={{ maxWidth: 520, margin: "32px auto" }}>
        <LangSwitch className="wt2-m-nav-lang" />
        <section className="wt2-m-tier" style={{ marginTop: 20 }}>
          <p className="wt2-m-eyebrow">{t.preview.eyebrow}</p>
          <h1>{t.preview.heading}</h1>
          <p role="status">{t.preview.text}</p>
          <Link href="/preview" className="wt2-m-btn wt2-m-btn-primary wt2-m-btn-block">{t.preview.browse}</Link>
          <Link href="/login" className="wt2-m-btn wt2-m-btn-tier wt2-m-btn-block">{t.preview.signIn}</Link>
        </section>
      </div>
    </main>
  );
}

export default function SignupPage() {
  if (WORKTEAMS_PUBLIC_REGISTRATION_OPEN) return <EnrollmentSignupPage />;
  return <PublicLangProvider page="signup"><PreviewNotice /></PublicLangProvider>;
}
