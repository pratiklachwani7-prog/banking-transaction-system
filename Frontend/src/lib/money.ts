export const MAX_AMOUNT_PAISE = 1_000_000_000_000;
export function parseRupees(raw: string): number {
  const text = raw.trim();
  if (!/^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(text))
    throw new Error(
      "Enter a positive rupee amount with up to two decimal places.",
    );
  const [whole, fraction = ""] = text.split("."),
    paise = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, "0"));
  if (paise <= 0n || paise > BigInt(MAX_AMOUNT_PAISE))
    throw new Error(
      "Amount must be greater than zero and within the transfer limit.",
    );
  return Number(paise);
}
export function formatPaise(value: number | string): string {
  if (typeof value === "number" && !Number.isSafeInteger(value))
    throw new Error("Invalid money value");
  if (typeof value === "string" && !/^-?\d+$/.test(value))
    throw new Error("Invalid money value");
  let amount = BigInt(value);
  const negative = amount < 0n;
  if (negative) amount = -amount;
  return `${negative ? "−" : ""}₹${new Intl.NumberFormat("en-IN", { maximumFractionDigits: 0 }).format(amount / 100n)}.${(amount % 100n).toString().padStart(2, "0")}`;
}
