export interface User {
  _id: string;
  name: string;
  email: string;
  systemUser: boolean;
}
export interface Account {
  _id: string;
  user: string;
  status: "ACTIVE" | "FROZEN" | "CLOSED";
  balancePaise: number;
  currency: string;
  kind: "ordinary" | "system";
  revision?: number;
  nickname?: string;
  createdAt?: string;
}
export interface Transaction {
  _id: string;
  fromAccount: string;
  toAccount: string;
  amountPaise: number;
  currency: string;
  operation: "transfer" | "funding" | "reversal";
  status: string;
  createdAt: string;
  direction?: "incoming" | "outgoing";
  reversalOf?: string;
  reversalStatus?: string;
  reversalTransactionId?: string | null;
}
export interface History {
  transactions: Transaction[];
  nextCursor: string | null;
}
export interface Statement {
  accountId: string;
  currency: string;
  openingBalancePaise: string;
  creditPaise: string;
  debitPaise: string;
  closingBalancePaise: string;
  entries: Array<{
    _id: string;
    transaction: string;
    type: string;
    amountPaise: number;
    createdAt: string;
  }>;
}
export interface AuditEvent {
  _id: string;
  eventType: string;
  actor: string;
  actorRole: string;
  subjectType: string;
  subjectId: string;
  reason?: string;
  createdAt: string;
}
export interface Reconciliation {
  complete: boolean;
  healthy: boolean;
  checkedAt: string;
  counts: { accounts: number; transactions: number; ledgerEntries: number };
  totals: { debitPaise: string; creditPaise: string };
  issues: Array<{
    code: string;
    transactionId?: string;
    accountId?: string;
    recordId?: string;
  }>;
}
