import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { it, expect, vi, beforeEach } from "vitest";
const mocks = vi.hoisted(() => ({ api: vi.fn(), reload: vi.fn() }));
vi.mock("../hooks", () => ({
  useResource: () => ({
    value: {
      accounts: [
        {
          _id: "111111111111111111111111",
          kind: "ordinary",
          status: "ACTIVE",
          currency: "INR",
          nickname: "Everyday",
          balancePaise: 100000,
        },
      ],
    },
    loading: false,
    error: "",
    reload: mocks.reload,
  }),
}));
vi.mock("../session", () => ({
  useSession: () => ({ user: { _id: "owner-1" } }),
}));
vi.mock("../lib/api", async () => {
  const actual =
    await vi.importActual<typeof import("../lib/api")>("../lib/api");
  return { ...actual, api: mocks.api };
});
import Transfer from "./Transfer";
beforeEach(() => mocks.api.mockReset());
async function fill(amount = "100.29") {
  const user = userEvent.setup();
  render(
    <MemoryRouter>
      <Transfer />
    </MemoryRouter>,
  );
  await user.type(
    screen.getByLabelText("Destination account ID"),
    "222222222222222222222222",
  );
  await user.type(screen.getByLabelText("Amount in rupees"), amount);
  return user;
}
it("requires explicit review before sending exact integer paise", async () => {
  const user = await fill();
  await user.click(screen.getByRole("button", { name: "Review transfer" }));
  expect(mocks.api).not.toHaveBeenCalled();
  expect(screen.getByText("₹100.29")).toBeInTheDocument();
  mocks.api.mockResolvedValue({
    transaction: { _id: "333333333333333333333333", amountPaise: 10029 },
  });
  await user.click(screen.getByRole("button", { name: "Confirm transfer" }));
  expect(JSON.parse(mocks.api.mock.calls[0][1].body)).toMatchObject({
    amountPaise: 10029,
    fromAccount: "111111111111111111111111",
    toAccount: "222222222222222222222222",
  });
  await screen.findByText("Transfer committed");
});
it("retains the exact request and key after an uncertain response", async () => {
  const user = await fill("0.29");
  mocks.api
    .mockRejectedValueOnce(new Error("Connection interrupted"))
    .mockResolvedValueOnce({
      transaction: { _id: "333333333333333333333333", amountPaise: 29 },
    });
  await user.click(screen.getByRole("button", { name: "Review transfer" }));
  await user.click(screen.getByRole("button", { name: "Confirm transfer" }));
  await screen.findByText("Connection interrupted");
  await user.click(screen.getByRole("button", { name: "Retry same transfer" }));
  expect(mocks.api.mock.calls[1][1].body).toBe(mocks.api.mock.calls[0][1].body);
  await waitFor(() => expect(mocks.reload).toHaveBeenCalled());
});
it("rejects overprecision without sending a request", async () => {
  const user = await fill("1.001");
  await user.click(screen.getByRole("button", { name: "Review transfer" }));
  expect(screen.getByRole("alert")).toHaveTextContent("two decimal places");
  expect(mocks.api).not.toHaveBeenCalled();
});
