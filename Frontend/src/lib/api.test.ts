import { it, expect, vi } from "vitest";
import { api, ApiError, PendingOperation } from "./api";
it("sends same-origin cookies and refuses malformed responses", async () => {
  const fetcher = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
  expect(await api("/accounts")).toEqual({ ok: true });
  expect(fetcher.mock.calls[0][1]?.credentials).toBe("same-origin");
  fetcher.mockResolvedValue(new Response("<html>", { status: 200 }));
  await expect(api("/accounts")).rejects.toThrow("Unexpected server response");
});
it("classifies errors and clears session through an unauthorized event", async () => {
  const listener = vi.fn();
  window.addEventListener("session-expired", listener);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response('{"message":"Invalid session"}', { status: 401 }),
  );
  await expect(api("/auth/me")).rejects.toMatchObject({ status: 401 });
  expect(listener).toHaveBeenCalledOnce();
  window.removeEventListener("session-expired", listener);
});
it("clears protected state for a malformed 401 response too", async () => {
  const listener = vi.fn();
  window.addEventListener("session-expired", listener);
  vi.spyOn(globalThis, "fetch").mockResolvedValue(
    new Response("<html>Unauthorized</html>", { status: 401 }),
  );
  await expect(api("/auth/me")).rejects.toMatchObject({ status: 401 });
  expect(listener).toHaveBeenCalledOnce();
  window.removeEventListener("session-expired", listener);
});
it("keeps a key through uncertain retries and separates changed actor or payload", () => {
  const operation = new PendingOperation();
  const a = operation.prepare("alice", { amountPaise: 29, toAccount: "x" });
  expect(
    operation.prepare("alice", { toAccount: "x", amountPaise: 29 }),
  ).toEqual(a);
  expect(
    operation.prepare("alice", { amountPaise: 30, toAccount: "x" })
      .idempotencyKey,
  ).not.toBe(a.idempotencyKey);
  expect(
    operation.prepare("bob", { amountPaise: 29, toAccount: "x" })
      .idempotencyKey,
  ).not.toBe(a.idempotencyKey);
  operation.clear();
  expect(
    operation.prepare("alice", { amountPaise: 29, toAccount: "x" })
      .idempotencyKey,
  ).not.toBe(a.idempotencyKey);
  expect(new ApiError(409, "INSUFFICIENT_FUNDS").status).toBe(409);
});
