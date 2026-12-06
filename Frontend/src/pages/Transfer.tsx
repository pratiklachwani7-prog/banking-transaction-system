import { useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, PendingOperation, errorMessage } from "../lib/api";
import { parseRupees, formatPaise } from "../lib/money";
import { usableAccount } from "../lib/accounts";
import { useResource } from "../hooks";
import { useSession } from "../session";
import {
  PageHeading,
  Panel,
  Field,
  Notice,
  Loading,
  Empty,
} from "../components";
import type { Account, Transaction } from "../types";
interface TransferInput extends Record<string, unknown> {
  fromAccount: string;
  toAccount: string;
  amountPaise: number;
  idempotencyKey: string;
}
export default function Transfer() {
  const { user } = useSession(),
    accounts = useResource<{ accounts: Account[] }>("/accounts"),
    pending = useRef(new PendingOperation());
  const [review, setReview] = useState<TransferInput | null>(null),
    [result, setResult] = useState<Transaction | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const choices =
    accounts.value?.accounts.filter(
      (a) => usableAccount(a) && a.kind === "ordinary" && a.status === "ACTIVE",
    ) || [];
  function prepare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    try {
      const data = new FormData(event.currentTarget),
        fromAccount = String(data.get("fromAccount")),
        toAccount = String(data.get("toAccount")).trim().toLowerCase(),
        amountPaise = parseRupees(String(data.get("amount")));
      if (!/^[a-f\d]{24}$/i.test(toAccount) || fromAccount === toAccount)
        throw new Error("Choose a different, valid destination account ID.");
      setReview(
        pending.current.prepare(user!._id, {
          fromAccount,
          toAccount,
          amountPaise,
        }),
      );
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  async function confirm() {
    if (!review || busy) return;
    setBusy(true);
    setError("");
    try {
      const outcome = await api<{ transaction: Transaction }>("/transactions", {
        method: "POST",
        body: JSON.stringify(review),
      });
      setResult(outcome.transaction);
      setReview(null);
      pending.current.clear();
      accounts.reload();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageHeading
        eyebrow="MOVE WITH CONFIDENCE"
        title="Make a transfer"
        description="Move fictional INR between active ordinary accounts. Review every detail before confirming."
      />
      {error && <Notice>{error}</Notice>}
      {accounts.error && <Notice>{accounts.error}</Notice>}
      {accounts.loading ? (
        <Loading />
      ) : result ? (
        <Panel title="Transfer committed">
          <div className="success-heading">✓</div>
          <h2>{formatPaise(result.amountPaise)} transferred</h2>
          <p>
            The paired ledger has been committed. Your transaction reference is:
          </p>
          <p className="mono break">{result._id}</p>
          <div className="button-row">
            <Link className="button primary" to={`/transactions/${result._id}`}>
              View transaction
            </Link>
            <button
              className="button secondary"
              onClick={() => {
                setResult(null);
                setError("");
              }}
            >
              New transfer
            </button>
          </div>
        </Panel>
      ) : !choices.length ? (
        <Panel>
          <Empty title="No active ordinary account">
            Create an account, or ask the system operator about an account
            restriction.
          </Empty>
          <Link to="/" className="button secondary">
            Back to overview
          </Link>
        </Panel>
      ) : (
        <div className="two-column">
          <Panel
            eyebrow="TRANSFER DETAILS"
            title={
              review ? "Review your transfer" : "Where should the funds go?"
            }
          >
            {review ? (
              <div>
                <dl className="detail-list">
                  <div>
                    <dt>From account</dt>
                    <dd className="mono break">{review.fromAccount}</dd>
                  </div>
                  <div>
                    <dt>Destination account</dt>
                    <dd className="mono break">{review.toAccount}</dd>
                  </div>
                  <div>
                    <dt>Amount</dt>
                    <dd className="review-amount">
                      {formatPaise(review.amountPaise)}
                    </dd>
                  </div>
                </dl>
                <Notice kind="info">
                  Confirming submits this exact request. If the connection is
                  interrupted, retry here with the same saved key.
                </Notice>
                <div className="button-row">
                  <button
                    className="button primary"
                    disabled={busy}
                    onClick={confirm}
                  >
                    {busy
                      ? "Committing…"
                      : error
                        ? "Retry same transfer"
                        : "Confirm transfer"}
                  </button>
                  <button
                    className="button secondary"
                    disabled={busy}
                    onClick={() => {
                      setReview(null);
                      setError("");
                    }}
                  >
                    Edit details
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={prepare}>
                <Field label="From account">
                  <select name="fromAccount" required>
                    {choices.map((a) => (
                      <option key={a._id} value={a._id}>
                        {a.nickname || `Account ${a._id.slice(-8)}`} ·{" "}
                        {formatPaise(a.balancePaise)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field
                  label="Destination account ID"
                  hint="Use the full 24-character account ID shared by the fictional recipient."
                >
                  <input
                    name="toAccount"
                    required
                    maxLength={24}
                    autoComplete="off"
                    className="mono"
                  />
                </Field>
                <Field
                  label="Amount in rupees"
                  hint="Use up to two decimal places. No real funds are involved."
                >
                  <div className="money-input">
                    <span>₹</span>
                    <input
                      name="amount"
                      inputMode="decimal"
                      placeholder="0.00"
                      required
                      autoComplete="off"
                    />
                  </div>
                </Field>
                <button className="button primary full">Review transfer</button>
              </form>
            )}
          </Panel>
          <aside className="guide-card">
            <p className="eyebrow">BEFORE YOU CONFIRM</p>
            <h2>Details matter.</h2>
            <div>
              <span>01</span>
              <p>Verify the recipient’s full account reference.</p>
            </div>
            <div>
              <span>02</span>
              <p>
                Funds move only when both accounts are active and the source has
                enough balance.
              </p>
            </div>
            <div>
              <span>03</span>
              <p>
                An uncertain response can be retried safely from the same
                confirmation screen.
              </p>
            </div>
            <small>Educational simulation · INR only</small>
          </aside>
        </div>
      )}
    </>
  );
}
