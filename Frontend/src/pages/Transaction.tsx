import { Link, useParams } from "react-router-dom";
import { useResource } from "../hooks";
import { formatPaise } from "../lib/money";
import {
  PageHeading,
  Panel,
  Loading,
  Notice,
  Status,
  dateTime,
} from "../components";
import type { Transaction as TransactionType } from "../types";
export default function Transaction() {
  const { transactionId = "" } = useParams(),
    data = useResource<{
      transaction: TransactionType;
      ledgerEntries: Array<{
        _id: string;
        type: string;
        account: string;
        transaction: string;
        amountPaise: number;
      }>;
    }>(`/transactions/${transactionId}`),
    tx = data.value?.transaction;
  return (
    <>
      <PageHeading
        eyebrow="FINANCIAL RECORD"
        title="Transaction details"
        description="A committed movement and its linked paired journal."
      />
      {data.loading ? (
        <Loading />
      ) : data.error ? (
        <Notice>{data.error}</Notice>
      ) : (
        tx && (
          <>
            <Panel>
              <div className="transaction-detail-top">
                <div>
                  <p className="eyebrow">{tx.operation.toUpperCase()}</p>
                  <h2 className="detail-amount">
                    {formatPaise(tx.amountPaise)}
                  </h2>
                </div>
                <Status
                  value={
                    tx.reversalStatus === "REVERSED" ? "REVERSED" : tx.status
                  }
                />
              </div>
              <dl className="detail-list">
                <div>
                  <dt>Transaction reference</dt>
                  <dd className="mono break">{tx._id}</dd>
                </div>
                <div>
                  <dt>Committed at</dt>
                  <dd>{dateTime(tx.createdAt)}</dd>
                </div>
                <div>
                  <dt>From account</dt>
                  <dd className="mono break">{tx.fromAccount}</dd>
                </div>
                <div>
                  <dt>To account</dt>
                  <dd className="mono break">{tx.toAccount}</dd>
                </div>
                {tx.reversalOf && (
                  <div>
                    <dt>Compensates original</dt>
                    <dd>
                      <Link
                        className="mono break"
                        to={`/transactions/${tx.reversalOf}`}
                      >
                        {tx.reversalOf}
                      </Link>
                    </dd>
                  </div>
                )}
                {tx.reversalTransactionId && (
                  <div>
                    <dt>Compensating transaction</dt>
                    <dd>
                      <Link
                        className="mono break"
                        to={`/transactions/${tx.reversalTransactionId}`}
                      >
                        {tx.reversalTransactionId}
                      </Link>
                    </dd>
                  </div>
                )}
              </dl>
              <Notice kind="info">
                A reversal is a new compensating movement. This original
                committed record is preserved.
              </Notice>
            </Panel>
            <Panel title="Paired ledger entries" eyebrow="TRACEABLE BY DESIGN">
              <div className="ledger-grid">
                {data.value?.ledgerEntries.map((entry) => (
                  <div className="ledger-entry" key={entry._id}>
                    <Status value={entry.type} />
                    <strong>{formatPaise(entry.amountPaise)}</strong>
                    <p className="mono break">Account {entry.account}</p>
                    <small className="mono break">Entry {entry._id}</small>
                  </div>
                ))}
              </div>
            </Panel>
          </>
        )
      )}
    </>
  );
}
