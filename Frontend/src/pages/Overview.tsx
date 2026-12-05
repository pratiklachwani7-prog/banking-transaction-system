import { useState } from "react";
import { Link } from "react-router-dom";
import { api, errorMessage } from "../lib/api";
import { formatPaise } from "../lib/money";
import {
  accountBalance,
  summarizeAccounts,
  usableAccount,
} from "../lib/accounts";
import { useResource } from "../hooks";
import { useSession } from "../session";
import {
  PageHeading,
  Panel,
  Notice,
  Loading,
  Empty,
  Status,
} from "../components";
import type { Account } from "../types";
export default function Overview() {
  const { user } = useSession(),
    accounts = useResource<{ accounts: Account[] }>("/accounts");
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  async function create() {
    setBusy(true);
    setMessage("");
    try {
      await api("/accounts", { method: "POST", body: "{}" });
      accounts.reload();
    } catch (e) {
      setMessage(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  const rows = accounts.value?.accounts || [],
    ordinary = rows.filter((a) => a.kind === "ordinary"),
    summary = summarizeAccounts(rows),
    total = summary.total;
  return (
    <>
      <PageHeading
        eyebrow="YOUR MONEY, CLEARLY"
        title={`Hello, ${user?.name.split(" ")[0]}.`}
        description="A clear view of your fictional accounts and their financial activity."
        action={
          <Link className="button primary" to="/transfer">
            Make a transfer
          </Link>
        }
      />
      {message && <Notice>{message}</Notice>}
      {summary.hasInvalid && (
        <Notice>
          Some account records need an integrity review. Totals are unavailable;
          no legacy money has been reinterpreted.
        </Notice>
      )}
      {accounts.error && (
        <Notice>
          {accounts.error}{" "}
          <button className="inline" onClick={accounts.reload}>
            Retry
          </button>
        </Notice>
      )}
      <div className="overview-grid">
        <section className="balance-card">
          <p className="eyebrow">TOTAL ORDINARY ACCOUNT BALANCE</p>
          <h2>{total === null ? "Unavailable" : formatPaise(total)}</h2>
          <p>
            Across {ordinary.length} owned{" "}
            {ordinary.length === 1 ? "account" : "accounts"} · INR
          </p>
          <div className="balance-bottom">
            <span>Fictional funds only</span>
            <span>Paired ledger backed</span>
          </div>
        </section>
        <div className="metric-card">
          <span className="metric-icon">▤</span>
          <p>Active accounts</p>
          <strong>{rows.filter((a) => a.status === "ACTIVE").length}</strong>
          <span className="muted">Ready for supported operations</span>
        </div>
        <div className="metric-card">
          <span className="metric-icon">◇</span>
          <p>Your record, protected</p>
          <strong className="text-metric">Traceable</strong>
          <span className="muted">Immutable transaction history</span>
        </div>
      </div>
      <Panel
        eyebrow="ACCOUNT WORKSPACE"
        title="Your accounts"
        action={
          <button className="button secondary" disabled={busy} onClick={create}>
            {busy ? "Creating…" : "Create account"}
          </button>
        }
      >
        {accounts.loading ? (
          <Loading />
        ) : !rows.length ? (
          <Empty title="Your first account starts here">
            Create a fictional INR account. It begins at zero; only an
            authorized system operator can issue fictional funds.
          </Empty>
        ) : (
          <div className="account-grid">
            {rows.map((a) => (
              <Link
                key={a._id}
                className="account-card"
                to={`/accounts/${a._id}`}
              >
                <div className="account-top">
                  <span className="account-icon">▤</span>
                  <Status value={a.status} />
                </div>
                <h3>
                  {a.nickname ||
                    (a.kind === "system"
                      ? "Issuance account"
                      : "Everyday account")}
                </h3>
                <p className="mono">•••• {a._id.slice(-8)}</p>
                <strong>{accountBalance(a)}</strong>
                {total !== null &&
                  BigInt(total) > 0n &&
                  ordinary.length > 1 &&
                  usableAccount(a) &&
                  a.kind === "ordinary" && (
                    <div
                      className="balance-share"
                      role="img"
                      aria-label={`${Number((BigInt(a.balancePaise) * 10000n) / BigInt(total)) / 100} percent of ordinary balances`}
                    >
                      <span
                        style={{
                          width: `${Number((BigInt(a.balancePaise) * 10000n) / BigInt(total)) / 100}%`,
                        }}
                      />
                    </div>
                  )}
                <div className="account-foot">
                  <span>
                    {a.currency} · {a.kind}
                  </span>
                  <span>View account</span>
                </div>
              </Link>
            ))}
          </div>
        )}
      </Panel>
      <section className="context-strip">
        <div>
          <p className="eyebrow">BUILT ON A CLEAR FINANCIAL RECORD</p>
          <h2>Every committed movement leaves a trace.</h2>
          <p>
            Transfers create matching debit and credit entries. Safe request
            keys protect retries; history keeps the original record intact.
          </p>
        </div>
        <Link
          className="button secondary"
          to={ordinary[0] ? `/accounts/${ordinary[0]._id}` : "/transfer"}
        >
          Explore your activity
        </Link>
      </section>
    </>
  );
}
