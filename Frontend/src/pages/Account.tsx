import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, PendingOperation, errorMessage } from "../lib/api";
import { formatPaise } from "../lib/money";
import { useResource } from "../hooks";
import { useSession } from "../session";
import {
  PageHeading,
  Panel,
  Field,
  Notice,
  Loading,
  Status,
  TxTable,
} from "../components";
import type { Account as AccountType, History, Statement } from "../types";
export function AccountHistory({ accountId }: { accountId: string }) {
  const [filters, setFilters] = useState<Record<string, string>>({}),
    [cursor, setCursor] = useState(""),
    [previous, setPrevious] = useState<string[]>([]);
  const params = new URLSearchParams({
    ...filters,
    limit: "25",
    ...(cursor ? { cursor } : {}),
  });
  const history = useResource<History>(
    `/accounts/${accountId}/transactions?${params}`,
  );
  function filter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget),
      next: Record<string, string> = {};
    for (const key of [
      "direction",
      "operation",
      "status",
      "transactionId",
      "reversalStatus",
    ]) {
      const value = String(data.get(key) || "").trim();
      if (value) next[key] = value;
    }
    for (const key of ["start", "end"]) {
      const value = String(data.get(key) || "");
      if (value) next[key] = `${value}T00:00:00.000Z`;
    }
    setFilters(next);
    setCursor("");
    setPrevious([]);
  }
  return (
    <Panel title="Transaction history" eyebrow="YOUR FINANCIAL TIMELINE">
      <form className="filters" onSubmit={filter}>
        <Field label="Direction">
          <select name="direction">
            <option value="">All movements</option>
            <option value="incoming">Incoming</option>
            <option value="outgoing">Outgoing</option>
          </select>
        </Field>
        <Field label="Type">
          <select name="operation">
            <option value="">All types</option>
            <option value="transfer">Transfer</option>
            <option value="funding">Fictional issuance</option>
            <option value="reversal">Reversal</option>
          </select>
        </Field>
        <Field label="Status">
          <select name="status">
            <option value="">All committed</option>
            <option value="COMPLETED">Completed</option>
          </select>
        </Field>
        <Field label="Reversal">
          <select name="reversalStatus">
            <option value="">All</option>
            <option value="REVERSED">Reversed original</option>
            <option value="NOT_REVERSED">Not reversed</option>
          </select>
        </Field>
        <Field label="From (UTC)">
          <input name="start" type="date" />
        </Field>
        <Field label="Before (UTC)">
          <input name="end" type="date" />
        </Field>
        <Field label="Transaction ID">
          <input
            name="transactionId"
            className="mono"
            placeholder="Exact reference"
            maxLength={24}
          />
        </Field>
        <button className="button secondary">Apply filters</button>
      </form>
      {history.error && <Notice>{history.error}</Notice>}
      {history.loading ? (
        <Loading />
      ) : (
        <TxTable rows={history.value?.transactions || []} />
      )}
      <div className="pagination">
        <span>Showing up to 25 records · newest first</span>
        <div className="button-row">
          <button
            className="button secondary small"
            disabled={!previous.length || history.loading}
            onClick={() => {
              setCursor(previous[previous.length - 1]);
              setPrevious((p) => p.slice(0, -1));
            }}
          >
            Previous page
          </button>
          <button
            className="button secondary small"
            disabled={!history.value?.nextCursor || history.loading}
            onClick={() => {
              setPrevious((p) => [...p, cursor]);
              setCursor(history.value!.nextCursor!);
            }}
          >
            Next page
          </button>
        </div>
      </div>
    </Panel>
  );
}
function Statements({ accountId }: { accountId: string }) {
  const [range, setRange] = useState(""),
    [enabled, setEnabled] = useState(false);
  const summary = useResource<Statement>(
    enabled
      ? `/accounts/${accountId}/transactions/summary${range ? `?${range}` : ""}`
      : null,
  );
  function load(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget),
      params = new URLSearchParams();
    for (const key of ["start", "end"]) {
      const value = String(data.get(key) || "");
      if (value) params.set(key, `${value}T00:00:00.000Z`);
    }
    setRange(params.toString());
    setEnabled(true);
    summary.reload();
  }
  return (
    <Panel title="Account statement" eyebrow="EXACT SNAPSHOT TOTALS">
      <form className="inline-form" onSubmit={load}>
        <Field label="Statement from (UTC)">
          <input name="start" type="date" />
        </Field>
        <Field label="Statement before (UTC)">
          <input name="end" type="date" />
        </Field>
        <button className="button secondary">Generate summary</button>
      </form>
      <p className="muted small-text">
        The full relevant opening history and movements are validated in one
        snapshot. Large statements may require a separate export process.
      </p>
      {summary.error && <Notice>{summary.error}</Notice>}
      {summary.loading && <Loading />}
      {summary.value && (
        <>
          <div className="summary-grid">
            {[
              ["Opening", summary.value.openingBalancePaise],
              ["Credits", summary.value.creditPaise],
              ["Debits", summary.value.debitPaise],
              ["Closing", summary.value.closingBalancePaise],
            ].map(([label, value]) => (
              <div key={label}>
                <span>{label}</span>
                <strong>{formatPaise(value)}</strong>
              </div>
            ))}
          </div>
          <a
            className="button secondary"
            href={`/api/accounts/${accountId}/transactions/statement?format=csv${range ? `&${range}` : ""}`}
          >
            Download CSV statement
          </a>
        </>
      )}
    </Panel>
  );
}
export default function Account() {
  const { accountId = "" } = useParams(),
    { user } = useSession(),
    resource = useResource<{ account: AccountType }>(`/accounts/${accountId}`);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [success, setSuccess] = useState(""),
    [closing, setClosing] = useState(false),
    [pending] = useState(() => new PendingOperation());
  const account = resource.value?.account;
  async function settings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!account) return;
    const data = new FormData(event.currentTarget);
    await command("settings", {
      nickname: String(data.get("nickname")).trim(),
      expectedRevision: account.revision ?? 0,
    });
  }
  async function command(action: string, payload: Record<string, unknown>) {
    if (!account || busy) return;
    setBusy(true);
    setError("");
    setSuccess("");
    try {
      await api(`/accounts/${accountId}/${action}`, {
        method: action === "settings" ? "PATCH" : "POST",
        body: JSON.stringify(pending.prepare(user!._id, { ...payload })),
      });
      pending.clear();
      setSuccess(
        action === "close"
          ? "Account closed. Historical records are preserved."
          : "Account settings updated.",
      );
      setClosing(false);
      resource.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        eyebrow="ACCOUNT WORKSPACE"
        title={account?.nickname || "Account details"}
        description="Balances, records and supported settings in one place."
        action={
          <Link className="button secondary" to="/">
            All accounts
          </Link>
        }
      />
      {resource.loading ? (
        <Loading />
      ) : resource.error ? (
        <Notice>{resource.error}</Notice>
      ) : (
        account && (
          <>
            <div className="account-detail-hero">
              <div>
                <div className="button-row">
                  <p className="eyebrow">
                    {account.kind === "system"
                      ? "FICTIONAL ISSUANCE"
                      : "ORDINARY INR ACCOUNT"}
                  </p>
                  <Status value={account.status} />
                </div>
                <h2>{formatPaise(account.balancePaise)}</h2>
                <p className="mono break">{account._id}</p>
              </div>
              <Link className="button light" to="/transfer">
                Make a transfer
              </Link>
            </div>
            {error && (
              <Notice>
                {error}{" "}
                <button className="inline" onClick={resource.reload}>
                  Refresh details
                </button>
              </Notice>
            )}
            {success && <Notice kind="success">{success}</Notice>}
            <AccountHistory accountId={accountId} />
            <Statements accountId={accountId} />
            <Panel title="Account settings" eyebrow="SUPPORTED LIFECYCLE">
              <div className="two-column settings-grid">
                <form
                  key={`${account._id}-${account.revision}`}
                  onSubmit={settings}
                >
                  <Field label="Account nickname">
                    <input
                      name="nickname"
                      defaultValue={account.nickname || ""}
                      maxLength={80}
                      required
                      disabled={
                        account.status === "CLOSED" || account.kind === "system"
                      }
                    />
                  </Field>
                  <button
                    className="button secondary"
                    disabled={
                      busy ||
                      account.status === "CLOSED" ||
                      account.kind === "system"
                    }
                  >
                    Save nickname
                  </button>
                  <p className="muted small-text">
                    Revision {account.revision ?? 0} · ownership, currency and
                    balances cannot be edited.
                  </p>
                </form>
                <div className="close-box">
                  <h3>Close this account</h3>
                  <p className="muted">
                    Only an active ordinary account with zero balance can close.
                    Closure is permanent; its history remains available.
                  </p>
                  {closing ? (
                    <>
                      <Notice kind="info">
                        Confirm closing account ending {account._id.slice(-8)}?
                      </Notice>
                      <div className="button-row">
                        <button
                          className="button danger"
                          disabled={busy}
                          onClick={() =>
                            command("close", {
                              expectedRevision: account.revision ?? 0,
                            })
                          }
                        >
                          Confirm account closure
                        </button>
                        <button
                          className="button secondary"
                          disabled={busy}
                          onClick={() => setClosing(false)}
                        >
                          Keep account
                        </button>
                      </div>
                    </>
                  ) : (
                    <button
                      className="button danger"
                      disabled={
                        busy ||
                        account.kind !== "ordinary" ||
                        account.status !== "ACTIVE" ||
                        account.balancePaise !== 0
                      }
                      onClick={() => setClosing(true)}
                    >
                      Review closure
                    </button>
                  )}
                </div>
              </div>
            </Panel>
          </>
        )
      )}
    </>
  );
}
