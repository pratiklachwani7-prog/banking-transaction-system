import {
  Children,
  cloneElement,
  isValidElement,
  useId,
  type ReactNode,
} from "react";
import { Link } from "react-router-dom";
import { formatPaise } from "./lib/money";
import type { Transaction } from "./types";
export function Notice({
  children,
  kind = "error",
}: {
  children: ReactNode;
  kind?: "error" | "success" | "info";
}) {
  return (
    <div
      className={`notice ${kind}`}
      role={kind === "error" ? "alert" : "status"}
    >
      {children}
    </div>
  );
}
export function Loading() {
  return (
    <div className="loading" role="status">
      <span className="spinner" />
      Loading your ledger…
    </div>
  );
}
export function Empty({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-mark">◎</span>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}
export function Status({ value }: { value: string }) {
  return (
    <span className={`status ${value.toLowerCase()}`}>
      {value.replaceAll("_", " ")}
    </span>
  );
}
export function Panel({
  title,
  eyebrow,
  action,
  children,
}: {
  title?: string;
  eyebrow?: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="panel">
      {(title || action) && (
        <div className="panel-heading">
          <div>
            {eyebrow && <p className="eyebrow">{eyebrow}</p>}
            <h2>{title}</h2>
          </div>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}
export function PageHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        <p className="eyebrow">{eyebrow}</p>
        <h1>{title}</h1>
        <p className="muted">{description}</p>
      </div>
      {action}
    </div>
  );
}
export function Field({
  label,
  children,
  hint,
}: {
  label: string;
  children: ReactNode;
  hint?: string;
}) {
  const id = useId();
  function bind(node: ReactNode): ReactNode {
    if (
      !isValidElement<{
        children?: ReactNode;
        id?: string;
        "aria-describedby"?: string;
      }>(node)
    )
      return node;
    if (
      typeof node.type === "string" &&
      ["input", "select", "textarea"].includes(node.type)
    )
      return cloneElement(node, {
        id,
        "aria-describedby": hint ? `${id}-hint` : undefined,
      });
    return cloneElement(node, {
      children: Children.map(node.props.children, bind),
    });
  }
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {Children.map(children, bind)}
      {hint && <small id={`${id}-hint`}>{hint}</small>}
    </div>
  );
}
export function TxTable({
  rows,
  detailBase = "/transactions/",
}: {
  rows: Transaction[];
  detailBase?: string;
}) {
  if (!rows.length)
    return (
      <Empty title="No transactions here yet">
        Committed activity will appear here. Your filters may also be hiding
        results.
      </Empty>
    );
  return (
    <div className="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Transaction</th>
            <th>Account movement</th>
            <th>Date</th>
            <th>State</th>
            <th className="number">Amount</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((t) => (
            <tr key={t._id}>
              <td>
                <Link className="transaction-link" to={`${detailBase}${t._id}`}>
                  {t.operation === "funding"
                    ? "Fictional issuance"
                    : t.operation === "reversal"
                      ? "Compensating reversal"
                      : "Fund transfer"}
                </Link>
                <small className="mono">{t._id}</small>
              </td>
              <td>
                <span className="capitalize">{t.direction || t.operation}</span>
                <small className="mono">
                  {t.fromAccount.slice(-8)} / {t.toAccount.slice(-8)}
                </small>
              </td>
              <td>{dateTime(t.createdAt)}</td>
              <td>
                <Status
                  value={
                    t.reversalStatus === "REVERSED" ? "REVERSED" : t.status
                  }
                />
              </td>
              <td
                className={`number money ${t.direction === "incoming" ? "positive" : ""}`}
              >
                {t.direction === "incoming"
                  ? "+"
                  : t.direction === "outgoing"
                    ? "−"
                    : ""}
                {formatPaise(t.amountPaise)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function dateTime(value: string) {
  const date = new Date(value);
  return Number.isFinite(date.getTime())
    ? new Intl.DateTimeFormat("en-IN", {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(date)
    : "—";
}
