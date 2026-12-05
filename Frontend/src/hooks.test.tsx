import { act, renderHook, waitFor } from "@testing-library/react";
import { it, expect, vi } from "vitest";
const request = vi.hoisted(() => vi.fn());
vi.mock("./lib/api", () => ({ api: request }));
import { useResource } from "./hooks";
it("clears a prior resource when a different account request fails", async () => {
  request
    .mockResolvedValueOnce({ name: "Prior account" })
    .mockRejectedValueOnce(new Error("Not found"));
  const { result, rerender } = renderHook(
    ({ path }) => useResource<{ name: string }>(path),
    { initialProps: { path: "/accounts/a" } },
  );
  await waitFor(() => expect(result.current.value?.name).toBe("Prior account"));
  rerender({ path: "/accounts/b" });
  await waitFor(() => expect(result.current.error).toBe("Not found"));
  expect(result.current.value).toBeNull();
});
it("ignores an old successful completion after a newer account has loaded", async () => {
  let finishOld!: (value: { name: string }) => void;
  request
    .mockImplementationOnce(
      () =>
        new Promise<{ name: string }>((resolve) => {
          finishOld = resolve;
        }),
    )
    .mockResolvedValueOnce({ name: "Current account" });
  const { result, rerender } = renderHook(
    ({ path }) => useResource<{ name: string }>(path),
    { initialProps: { path: "/accounts/old" } },
  );
  rerender({ path: "/accounts/current" });
  await waitFor(() =>
    expect(result.current.value?.name).toBe("Current account"),
  );
  await act(async () => finishOld({ name: "Stale account" }));
  expect(result.current.value?.name).toBe("Current account");
});
