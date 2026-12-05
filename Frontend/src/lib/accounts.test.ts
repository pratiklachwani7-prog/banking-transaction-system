import { it, expect } from "vitest";
import { accountBalance, summarizeAccounts } from "./accounts";
const valid = {
  _id: "1",
  kind: "ordinary",
  status: "ACTIVE",
  currency: "INR",
  balancePaise: 29,
};
it("sums valid ordinary balances exactly and excludes issuance balances", () => {
  expect(
    summarizeAccounts([
      valid,
      { ...valid, _id: "2", balancePaise: 11 },
      { ...valid, _id: "3", kind: "system", balancePaise: -40 },
    ]).total,
  ).toBe("40");
});
it("refuses to invent totals or crash when old or malformed account records are returned", () => {
  for (const broken of [
    { ...valid, balancePaise: undefined },
    { ...valid, balancePaise: -1 },
    { ...valid, currency: "USD" },
    { ...valid, status: "INVALID" },
  ]) {
    expect(summarizeAccounts([valid, broken]).total).toBeNull();
    expect(accountBalance(broken)).toBe("Unavailable");
  }
});
