import { useRef, useState, type FormEvent } from "react";
import { api, PendingOperation, errorMessage } from "../lib/api";
import { parseRupees, formatPaise } from "../lib/money";
import { accountBalance } from "../lib/accounts";
import { useResource } from "../hooks";
import { useSession } from "../session";
import {
  PageHeading,
  Panel,
  Field,
  Notice,
  Loading,
  Empty,
  Status,
  dateTime,
} from "../components";
import type {
  Account,
  Transaction,
  History,
  Reconciliation,
  AuditEvent,
} from "../types";
type Tab = "accounts" | "transactions" | "reconciliation" | "audit";
interface Review {
  title: string;
  url: string;
  payload: Record<string, unknown>;
  description: string;
}
export default function Admin() {
  const { user } = useSession();
  const [tab, setTab] = useState<Tab>("accounts"),
    [lookup, setLookup] = useState(""),
    [query, setQuery] = useState(""),
    [cursor, setCursor] = useState(""),
    [auditSubject, setAuditSubject] = useState("");
  const [review, setReview] = useState<Review | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(""),
    [selected, setSelected] = useState<Transaction | null>(null);
  const pending = useRef(new PendingOperation());
  const accounts = useResource<{
    accounts: Account[];
    nextCursor?: string | null;
  }>(tab === "accounts" ? "/admin/accounts?limit=25" : null);
  const account = useResource<{ account: Account }>(
    lookup ? `/admin/accounts/${lookup}` : null,
  );
  const transactions = useResource<History>(
    tab === "transactions"
      ? `/admin/transactions?limit=25${query ? `&${query}` : ""}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`
      : null,
  );
  const report = useResource<Reconciliation>(
    tab === "reconciliation" ? "/reconciliation" : null,
  );
  const events = useResource<{
    events: AuditEvent[];
    nextCursor: string | null;
  }>(
    tab === "audit"
      ? `/admin/audit-events?limit=25${auditSubject ? `&subjectId=${auditSubject}` : ""}`
      : null,
  );
  function prepare(
    title: string,
    url: string,
    payload: Record<string, unknown>,
    description: string,
  ) {
    setError("");
    setSuccess("");
    setReview({
      title,
      url,
      payload: pending.current.prepare(`${user!._id}:${url}`, payload),
      description,
    });
  }
  async function confirm() {
    if (!review || busy) return;
    setBusy(true);
    setError("");
    try {
      const result = await api<{ transaction?: Transaction; eventId?: string }>(
        review.url,
        { method: "POST", body: JSON.stringify(review.payload) },
      );
      setSuccess(
        `${review.title} committed. Reference ${result.transaction?._id || result.eventId || "recorded in audit"}.`,
      );
      setReview(null);
      pending.current.clear();
      accounts.reload();
      account.reload();
      transactions.reload();
      report.reload();
      events.reload();
      setSelected(null);
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  function lookupAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const id = String(new FormData(event.currentTarget).get("accountId"))
      .trim()
      .toLowerCase();
    setError("");
    if (!/^[a-f\d]{24}$/.test(id)) {
      setError("Enter a valid full account ID.");
      return;
    }
    setLookup(id);
    account.reload();
  }
  function state(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account.value) return;
    const data = new FormData(event.currentTarget),
      a = account.value.account;
    prepare(
      "Account state change",
      `/admin/accounts/${a._id}/state`,
      {
        status: String(data.get("status")),
        reason: String(data.get("reason")).trim(),
        expectedRevision: a.revision ?? 0,
      },
      `Account ending ${a._id.slice(-8)} · ${a.status} to ${data.get("status")} · revision ${a.revision ?? 0}`,
    );
  }
  function fund(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    try {
      const toAccount = String(data.get("toAccount")).trim().toLowerCase();
      if (!/^[a-f\d]{24}$/.test(toAccount))
        throw new Error("Enter a valid destination account ID.");
      const amountPaise = parseRupees(String(data.get("amount")));
      prepare(
        "Fictional issuance",
        "/transactions/system/initial-funds",
        { toAccount, amountPaise },
        `${formatPaise(amountPaise)} fictional INR to ${toAccount}`,
      );
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  function reverse(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!selected) return;
    const reason = String(
      new FormData(event.currentTarget).get("reason"),
    ).trim();
    prepare(
      "Compensating reversal",
      `/transactions/${selected._id}/reversals`,
      { reason },
      `Full ${formatPaise(selected.amountPaise)} reversal of ${selected._id}. Both ordinary accounts must be active and the original recipient must still have funds.`,
    );
  }
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget),
      params = new URLSearchParams();
    for (const key of ["transactionId", "operation", "status"]) {
      const value = String(data.get(key) || "").trim();
      if (value) params.set(key, value);
    }
    setQuery(params.toString());
    setCursor("");
    setSelected(null);
  }
  return (
    <>
      <PageHeading
        eyebrow="SYSTEM OPERATIONS"
        title="Financial control room"
        description="Authorized fictional-account operations, immutable evidence and read-only integrity diagnostics."
      />
      <Notice kind="info">
        System access is checked by the backend on every operation. No real
        funds or credentials belong here.
      </Notice>
      {error && <Notice>{error}</Notice>}
      {success && <Notice kind="success">{success}</Notice>}
      <div
        className="tabs"
        role="tablist"
        aria-label="Administrative workspace"
      >
        {(["accounts", "transactions", "reconciliation", "audit"] as Tab[]).map(
          (item) => (
            <button
              key={item}
              role="tab"
              aria-selected={tab === item}
              className={tab === item ? "active" : ""}
              onClick={() => {
                setTab(item);
                setError("");
              }}
            >
              {item === "audit"
                ? "Audit timeline"
                : item[0].toUpperCase() + item.slice(1)}
            </button>
          ),
        )}
      </div>
      {review && (
        <section
          className="confirmation"
          role="dialog"
          aria-modal="true"
          aria-labelledby="review-heading"
          onKeyDown={(event) => {
            if (event.key === "Escape" && !busy) {
              setReview(null);
              setError("");
            }
            if (event.key === "Tab") {
              const controls =
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  "button:not([disabled])",
                );
              const first = controls[0],
                last = controls[controls.length - 1];
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }
          }}
        >
          <div className="confirmation-card">
            <p className="eyebrow">REVIEW ADMINISTRATIVE ACTION</p>
            <h2 id="review-heading">{review.title}</h2>
            <p className="break">{review.description}</p>
            {"reason" in review.payload && (
              <p>Reason: {String(review.payload.reason)}</p>
            )}
            <Notice kind="info">
              This exact request keeps its key through uncertain retries.
              Confirm only after checking the details.
            </Notice>
            {error && <Notice>{error}</Notice>}
            <div className="button-row">
              <button
                autoFocus
                className="button primary"
                disabled={busy}
                onClick={confirm}
              >
                {busy
                  ? "Committing…"
                  : error
                    ? "Retry saved action"
                    : "Confirm action"}
              </button>
              <button
                className="button secondary"
                disabled={busy}
                onClick={() => {
                  setReview(null);
                  setError("");
                }}
              >
                Cancel review
              </button>
            </div>
          </div>
        </section>
      )}
      {tab === "accounts" && (
        <>
          <Panel title="Account monitoring" eyebrow="BOUNDED ACCOUNT VIEW">
            {accounts.loading ? (
              <Loading />
            ) : accounts.error ? (
              <Notice>{accounts.error} Use account lookup below.</Notice>
            ) : !accounts.value?.accounts.length ? (
              <Empty title="No accounts to display">
                Create fictional customer accounts or use the lookup below.
              </Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Account</th>
                      <th>Kind</th>
                      <th>Status</th>
                      <th className="number">Balance</th>
                      <th>Management</th>
                    </tr>
                  </thead>
                  <tbody>
                    {accounts.value.accounts.map((a) => (
                      <tr key={a._id}>
                        <td>
                          <strong>{a.nickname || "Fictional account"}</strong>
                          <small className="mono">{a._id}</small>
                        </td>
                        <td>{a.kind}</td>
                        <td>
                          <Status value={a.status} />
                        </td>
                        <td className="number money">{accountBalance(a)}</td>
                        <td>
                          <button
                            className="button secondary small"
                            onClick={() => setLookup(a._id)}
                          >
                            Manage account
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <p className="muted small-text">
              Up to 25 accounts. Look up a full reference to manage another
              account.
            </p>
          </Panel>
          <div className="two-column">
            <Panel
              title="Account lookup"
              eyebrow="CONTROLLED STATE TRANSITIONS"
            >
              <form className="inline-form" onSubmit={lookupAccount}>
                <Field label="Account ID">
                  <input
                    name="accountId"
                    required
                    className="mono"
                    maxLength={24}
                  />
                </Field>
                <button className="button secondary">Find account</button>
              </form>
              {account.loading && <Loading />}
              {account.error && <Notice>{account.error}</Notice>}
              {account.value && (
                <div className="lookup-result">
                  <p className="mono break">{account.value.account._id}</p>
                  <div className="button-row">
                    <Status value={account.value.account.status} />
                    <strong>
                      {formatPaise(account.value.account.balancePaise)}
                    </strong>
                  </div>
                  <p className="muted">
                    {account.value.account.kind} account · revision{" "}
                    {account.value.account.revision ?? 0}
                  </p>
                  <form onSubmit={state}>
                    <Field label="Target account status">
                      <select
                        name="status"
                        disabled={
                          account.value.account.kind === "system" ||
                          account.value.account.status === "CLOSED"
                        }
                      >
                        <option value="FROZEN">FROZEN</option>
                        <option value="ACTIVE">ACTIVE</option>
                        <option value="CLOSED">CLOSED</option>
                      </select>
                    </Field>
                    <Field label="Administrative reason">
                      <textarea
                        name="reason"
                        minLength={3}
                        maxLength={500}
                        required
                        disabled={
                          account.value.account.kind === "system" ||
                          account.value.account.status === "CLOSED"
                        }
                      />
                    </Field>
                    <button
                      className="button primary"
                      disabled={
                        account.value.account.kind === "system" ||
                        account.value.account.status === "CLOSED"
                      }
                    >
                      Review state change
                    </button>
                  </form>
                </div>
              )}
            </Panel>
            <Panel
              title="Issue fictional funds"
              eyebrow="DESIGNATED SYSTEM SOURCE"
            >
              <p className="muted">
                This is simulated issuance, not a real deposit. The backend
                derives the protected system source.
              </p>
              <form onSubmit={fund}>
                <Field label="Recipient account ID">
                  <input
                    name="toAccount"
                    required
                    className="mono"
                    maxLength={24}
                  />
                </Field>
                <Field label="Fictional issuance amount (rupees)">
                  <input
                    name="amount"
                    inputMode="decimal"
                    required
                    placeholder="0.00"
                  />
                </Field>
                <button className="button secondary">
                  Review fictional issuance
                </button>
              </form>
            </Panel>
          </div>
        </>
      )}
      {tab === "transactions" && (
        <>
          <Panel
            title="Transaction monitoring"
            eyebrow="COMMITTED FINANCIAL ACTIVITY"
          >
            <form className="filters" onSubmit={filter}>
              <Field label="Monitor transaction ID">
                <input name="transactionId" maxLength={24} className="mono" />
              </Field>
              <Field label="Monitor type">
                <select name="operation">
                  <option value="">All types</option>
                  <option value="transfer">Transfer</option>
                  <option value="funding">Fictional issuance</option>
                  <option value="reversal">Reversal</option>
                </select>
              </Field>
              <Field label="Monitor status">
                <select name="status">
                  <option value="">All committed</option>
                  <option value="COMPLETED">Completed</option>
                </select>
              </Field>
              <button className="button secondary">Filter monitoring</button>
            </form>
            {transactions.loading ? (
              <Loading />
            ) : transactions.error ? (
              <Notice>{transactions.error}</Notice>
            ) : !transactions.value?.transactions.length ? (
              <Empty title="No matching transactions">
                Committed fictional financial activity will appear here.
              </Empty>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Reference</th>
                      <th>Operation</th>
                      <th>Date</th>
                      <th className="number">Amount</th>
                      <th>Review</th>
                    </tr>
                  </thead>
                  <tbody>
                    {transactions.value.transactions.map((t) => (
                      <tr key={t._id}>
                        <td className="mono">
                          {t._id}
                          <small>
                            {t.reversalStatus === "REVERSED"
                              ? "Compensated"
                              : t.status}
                          </small>
                        </td>
                        <td>{t.operation}</td>
                        <td>{dateTime(t.createdAt)}</td>
                        <td className="number money">
                          {formatPaise(t.amountPaise)}
                        </td>
                        <td>
                          <button
                            className="button secondary small"
                            onClick={() => setSelected(t)}
                          >
                            Review transaction
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            <div className="pagination">
              <button
                className="button secondary small"
                onClick={() => setCursor("")}
                disabled={!cursor}
              >
                Newest page
              </button>
              <button
                className="button secondary small"
                disabled={
                  !transactions.value?.nextCursor || transactions.loading
                }
                onClick={() => setCursor(transactions.value!.nextCursor!)}
              >
                Next monitoring page
              </button>
            </div>
          </Panel>
          {selected && (
            <Panel
              title="Review financial movement"
              eyebrow="IMMUTABLE ORIGINAL RECORD"
            >
              <dl className="detail-list">
                <div>
                  <dt>Reference</dt>
                  <dd className="mono break">{selected._id}</dd>
                </div>
                <div>
                  <dt>From / to</dt>
                  <dd className="mono break">
                    {selected.fromAccount}
                    <br />
                    {selected.toAccount}
                  </dd>
                </div>
                <div>
                  <dt>Amount / state</dt>
                  <dd>
                    {formatPaise(selected.amountPaise)} ·{" "}
                    {selected.reversalStatus || selected.status}
                  </dd>
                </div>
              </dl>
              {selected.operation === "transfer" &&
              selected.reversalStatus !== "REVERSED" ? (
                <form onSubmit={reverse}>
                  <Field label="Reversal reason">
                    <textarea
                      name="reason"
                      minLength={3}
                      maxLength={500}
                      required
                    />
                  </Field>
                  <button className="button danger">
                    Review full reversal
                  </button>
                </form>
              ) : (
                <Notice kind="info">
                  This operation is not eligible for a new ordinary-transfer
                  reversal. Issuance and reversal-of-reversal are unsupported.
                </Notice>
              )}
            </Panel>
          )}
        </>
      )}
      {tab === "reconciliation" && (
        <Panel
          title="Financial integrity report"
          eyebrow="READ-ONLY SNAPSHOT"
          action={
            <button className="button secondary" onClick={report.reload}>
              Run reconciliation
            </button>
          }
        >
          {report.loading ? (
            <Loading />
          ) : report.error ? (
            <Notice>{report.error}</Notice>
          ) : (
            report.value && (
              <>
                <div
                  className={`integrity-heading ${report.value.healthy ? "healthy" : "unhealthy"}`}
                >
                  <span>{report.value.healthy ? "✓" : "!"}</span>
                  <div>
                    <h2>
                      {report.value.healthy
                        ? "Journal and balances reconcile"
                        : "Integrity findings need review"}
                    </h2>
                    <p>
                      {report.value.complete
                        ? "Complete bounded snapshot"
                        : "Incomplete report"}{" "}
                      · {dateTime(report.value.checkedAt)}
                    </p>
                  </div>
                </div>
                <div className="summary-grid">
                  <div>
                    <span>Accounts checked</span>
                    <strong>{report.value.counts.accounts}</strong>
                  </div>
                  <div>
                    <span>Transactions</span>
                    <strong>{report.value.counts.transactions}</strong>
                  </div>
                  <div>
                    <span>Ledger entries</span>
                    <strong>{report.value.counts.ledgerEntries}</strong>
                  </div>
                  <div>
                    <span>Findings</span>
                    <strong>{report.value.issues.length}</strong>
                  </div>
                </div>
                <dl className="detail-list">
                  <div>
                    <dt>Total debits</dt>
                    <dd>{formatPaise(report.value.totals.debitPaise)}</dd>
                  </div>
                  <div>
                    <dt>Total credits</dt>
                    <dd>{formatPaise(report.value.totals.creditPaise)}</dd>
                  </div>
                </dl>
                {report.value.issues.map((issue, i) => (
                  <Notice key={`${issue.code}-${i}`}>
                    {issue.code}{" "}
                    <span className="mono break">
                      {issue.transactionId ||
                        issue.accountId ||
                        issue.recordId ||
                        ""}
                    </span>
                  </Notice>
                ))}
                <p className="muted">
                  No records were repaired or migrated. A healthy report checks
                  internal consistency; it does not certify production
                  readiness.
                </p>
              </>
            )
          )}
        </Panel>
      )}
      {tab === "audit" && (
        <Panel
          title="Administrative audit timeline"
          eyebrow="APPEND-ONLY EVIDENCE"
        >
          <form
            className="inline-form"
            onSubmit={(e) => {
              e.preventDefault();
              const value = String(
                new FormData(e.currentTarget).get("subjectId"),
              ).trim();
              if (value && !/^[a-f\d]{24}$/i.test(value)) {
                setError("Enter a valid subject ID.");
                return;
              }
              setError("");
              setAuditSubject(value);
            }}
          >
            <Field label="Audit subject ID">
              <input
                name="subjectId"
                maxLength={24}
                className="mono"
                placeholder="Optional exact account or transaction"
              />
            </Field>
            <button className="button secondary">Filter audit</button>
          </form>
          {events.loading ? (
            <Loading />
          ) : events.error ? (
            <Notice>{events.error}</Notice>
          ) : !events.value?.events.length ? (
            <Empty title="No audit events here">
              Prospective events appear when audited operations commit.
            </Empty>
          ) : (
            <div className="timeline">
              {events.value.events.map((event) => (
                <article key={event._id}>
                  <span className="timeline-mark" />
                  <div>
                    <div className="timeline-top">
                      <strong>{event.eventType.replaceAll("_", " ")}</strong>
                      <time>{dateTime(event.createdAt)}</time>
                    </div>
                    <p className="mono break">
                      {event.subjectType}: {event.subjectId}
                    </p>
                    <small>
                      Actor {event.actor} · {event.actorRole}
                    </small>
                    {event.reason && (
                      <p className="audit-reason">{event.reason}</p>
                    )}
                  </div>
                </article>
              ))}
            </div>
          )}
          <p className="muted small-text">
            Newest 25 events. Older administrative history remains preserved in
            the backend.
          </p>
        </Panel>
      )}
    </>
  );
}
