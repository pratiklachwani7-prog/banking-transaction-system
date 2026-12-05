import { formatPaise } from "./money";
type Candidate = {
  kind?: unknown;
  status?: unknown;
  currency?: unknown;
  balancePaise?: unknown;
};
export function usableAccount(account: Candidate): account is {
  kind: "ordinary" | "system";
  status: "ACTIVE" | "FROZEN" | "CLOSED";
  currency: "INR";
  balancePaise: number;
} {
  return (
    ["ordinary", "system"].includes(String(account.kind)) &&
    ["ACTIVE", "FROZEN", "CLOSED"].includes(String(account.status)) &&
    account.currency === "INR" &&
    typeof account.balancePaise === "number" &&
    Number.isSafeInteger(account.balancePaise) &&
    (account.kind === "system" || account.balancePaise >= 0)
  );
}
export function accountBalance(account: Candidate) {
  return usableAccount(account)
    ? formatPaise(account.balancePaise)
    : "Unavailable";
}
export function summarizeAccounts(accounts: ReadonlyArray<Candidate>) {
  const hasInvalid = accounts.some((account) => !usableAccount(account));
  return {
    hasInvalid,
    total: hasInvalid
      ? null
      : accounts
          .reduce(
            (sum, account) =>
              sum +
              (account.kind === "ordinary"
                ? BigInt(account.balancePaise as number)
                : 0n),
            0n,
          )
          .toString(),
  };
}
