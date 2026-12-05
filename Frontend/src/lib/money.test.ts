import { describe, it, expect } from "vitest";
import { parseRupees, formatPaise } from "./money";
describe("integer money", () => {
  it("parses decimal text lexically to exact paise", () => {
    expect(parseRupees("0.29")).toBe(29);
    expect(parseRupees(" 100.5 ")).toBe(10050);
    expect(parseRupees("100")).toBe(10000);
    expect(parseRupees("10000000000")).toBe(1000000000000);
  });
  it("rejects invalid, negative, zero, exponential, grouped, unsafe or overprecision inputs", () => {
    for (const value of [
      "0",
      "-1",
      "1.001",
      "1e3",
      "1,000",
      ".5",
      "NaN",
      "Infinity",
      "10000000000.01",
      "",
      "01.00",
    ])
      expect(() => parseRupees(value)).toThrow();
  });
  it("formats safe balances and large aggregate integer strings exactly", () => {
    expect(formatPaise(29)).toBe("₹0.29");
    expect(formatPaise(-10000)).toBe("−₹100.00");
    expect(formatPaise("900719925474099312")).toBe(
      "₹9,00,71,99,25,47,40,993.12",
    );
  });
});
