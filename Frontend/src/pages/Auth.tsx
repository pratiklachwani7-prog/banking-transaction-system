import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { useSession } from "../session";
import { Field, Notice } from "../components";
export default function Auth({ register = false }: { register?: boolean }) {
  const { user, refresh } = useSession(),
    navigate = useNavigate();
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  if (user) return <Navigate to="/" replace />;
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError("");
    try {
      await api(`/auth/${register ? "register" : "login"}`, {
        method: "POST",
        body: JSON.stringify({
          email: fields.get("email"),
          password: fields.get("password"),
          ...(register ? { name: fields.get("name") } : {}),
        }),
      });
      if (await refresh()) navigate("/");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to sign in");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-layout">
      <aside className="auth-story">
        <Link to="/login" className="brand">
          <span className="brand-mark">a</span>Aster<span>Ledger</span>
        </Link>
        <div>
          <p className="eyebrow">CLEAR RECORDS. CONFIDENT DECISIONS.</p>
          <h1>
            Every movement.
            <br />
            Accounted for.
          </h1>
          <p>
            A considered space for managing fictional accounts, moving funds and
            understanding the story behind every transaction.
          </p>
          <div className="auth-proof">
            <span>01</span>
            <div>
              <strong>Integrity at the core</strong>
              <p>
                Paired records. Safe retries. A traceable financial timeline.
              </p>
            </div>
          </div>
        </div>
        <p className="auth-footnote">
          Educational banking simulation · Fictional INR only
        </p>
      </aside>
      <section className="auth-form-side">
        <div className="auth-card">
          <p className="eyebrow">WELCOME TO ASTER LEDGER</p>
          <h2>{register ? "Open your workspace" : "Good to see you again."}</h2>
          <p className="muted">
            {register
              ? "Create a fictional customer profile to explore banking with integrity."
              : "Sign in to your accounts and financial timeline."}
          </p>
          {error && <Notice>{error}</Notice>}
          <form onSubmit={submit}>
            {register && (
              <Field label="Full name">
                <input
                  name="name"
                  autoComplete="name"
                  maxLength={100}
                  required
                />
              </Field>
            )}
            <Field label="Email address">
              <input
                type="email"
                name="email"
                autoComplete="email"
                required
                maxLength={254}
              />
            </Field>
            <Field
              label="Password"
              hint={
                register
                  ? "At least 12 characters; at most 72 UTF-8 bytes."
                  : undefined
              }
            >
              <input
                type="password"
                name="password"
                autoComplete={register ? "new-password" : "current-password"}
                minLength={register ? 12 : undefined}
                required
              />
            </Field>
            <button className="button primary full" disabled={busy}>
              {busy
                ? "Please wait…"
                : register
                  ? "Create customer profile"
                  : "Sign in securely"}
            </button>
          </form>
          <p className="auth-switch">
            {register ? "Already have a profile?" : "New to Aster Ledger?"}{" "}
            <Link to={register ? "/login" : "/register"}>
              {register ? "Sign in" : "Create a profile"}
            </Link>
          </p>
          <div className="security-note">
            <span>◇</span>
            <p>
              No real banking credentials. This platform handles fictional funds
              only.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
