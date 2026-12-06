import { test, expect, type Page } from "@playwright/test";
import { mkdirSync } from "node:fs";
const password = () => {
  if (!process.env.BANK_E2E_PASSWORD)
    throw new Error("Owned harness password missing");
  return process.env.BANK_E2E_PASSWORD;
};
async function login(page: Page, email: string) {
  await page.goto("/login");
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password());
  await page.getByRole("button", { name: "Sign in securely" }).click();
  await expect(page.getByRole("heading", { name: /Hello,/ })).toBeVisible();
}
test("customer and system workflows commit real financial state safely end to end", async ({
  page,
  browser,
}) => {
  await page.goto("/register");
  await page.getByLabel("Full name").fill("Fictional Browser Customer");
  await page
    .getByLabel("Email address", { exact: true })
    .fill("browser-customer@example.test");
  await page.getByLabel("Password", { exact: true }).fill(password());
  await page.getByRole("button", { name: "Create customer profile" }).click();
  await expect(
    page.getByRole("heading", { name: "Hello, Fictional." }),
  ).toBeVisible();
  for (let i = 1; i <= 3; i++) {
    await page
      .getByRole("button", { name: "Create account", exact: true })
      .click();
    await expect(page.locator(".account-card")).toHaveCount(i);
  }
  const accountIds = await page
    .locator(".account-card")
    .evaluateAll((links) =>
      links.map((link) => link.getAttribute("href")!.split("/").pop()!),
    );
  const [from, to, empty] = accountIds;
  await page.goto(`/accounts/${from}`);
  await page
    .getByLabel("Account nickname", { exact: true })
    .fill("Daily account");
  await page.getByRole("button", { name: "Save nickname" }).click();
  await expect(
    page.getByRole("heading", { name: "Daily account", exact: true }),
  ).toBeVisible();
  await page.goto(`/accounts/${empty}`);
  await page
    .getByRole("button", { name: "Review closure", exact: true })
    .click();
  await page.getByRole("button", { name: "Confirm account closure" }).click();
  await expect(
    page.getByText("Account closed. Historical records are preserved."),
  ).toBeVisible();
  await page.goto("/admin");
  await expect(page.getByRole("alert")).toContainText(
    "System permission is required",
  );
  expect((await page.request.get("/api/admin/accounts")).status()).toBe(403);
  const adminContext = await browser.newContext(),
    admin = await adminContext.newPage();
  await login(admin, "issuer.e2e@example.test");
  await admin.getByRole("link", { name: "System operations" }).click();
  await admin.getByLabel("Recipient account ID", { exact: true }).fill(from);
  await admin.getByLabel("Fictional issuance amount (rupees)").fill("1000");
  await admin
    .getByRole("button", { name: "Review fictional issuance" })
    .click();
  await admin.getByRole("button", { name: "Confirm action" }).click();
  await expect(
    admin
      .getByRole("status")
      .filter({ hasText: "Fictional issuance committed" }),
  ).toBeVisible();
  await admin.getByLabel("Account ID", { exact: true }).fill(from);
  await admin
    .getByRole("button", { name: "Find account", exact: true })
    .click();
  await expect(admin.locator(".lookup-result")).toBeVisible();
  await admin.getByLabel("Target account status").selectOption("FROZEN");
  await admin
    .getByLabel("Administrative reason")
    .fill("Fictional browser freeze check");
  await admin.getByRole("button", { name: "Review state change" }).click();
  await admin.getByRole("button", { name: "Confirm action" }).click();
  await expect(admin.locator(".lookup-result .status")).toHaveText("FROZEN");
  await page.goto(`/accounts/${from}`);
  await expect(page.locator(".account-detail-hero .status")).toHaveText(
    "FROZEN",
  );
  await admin.getByLabel("Target account status").selectOption("ACTIVE");
  await admin
    .getByLabel("Administrative reason")
    .fill("Fictional browser unfreeze check");
  await admin.getByRole("button", { name: "Review state change" }).click();
  await admin.getByRole("button", { name: "Confirm action" }).click();
  await expect(admin.locator(".lookup-result .status")).toHaveText("ACTIVE");
  await page.goto("/transfer");
  await page.getByLabel("From account", { exact: true }).selectOption(from);
  await page.getByLabel("Destination account ID", { exact: true }).fill(to);
  await page.getByLabel("Amount in rupees", { exact: true }).fill("100.29");
  await page
    .getByRole("button", { name: "Review transfer", exact: true })
    .click();
  let savedId = "",
    savedKey = "",
    interrupted = false;
  await page.route("**/api/transactions", async (route) => {
    if (route.request().method() !== "POST") {
      await route.continue();
      return;
    }
    const response = await route.fetch();
    const body = await response.json();
    if (!interrupted) {
      interrupted = true;
      savedId = body.transaction._id;
      savedKey = route.request().postDataJSON().idempotencyKey;
      await route.abort("connectionfailed");
    } else {
      expect(route.request().postDataJSON().idempotencyKey).toBe(savedKey);
      expect(body.transaction._id).toBe(savedId);
      await route.fulfill({ response });
    }
  });
  await page
    .getByRole("button", { name: "Confirm transfer", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("Connection interrupted");
  await page.getByRole("button", { name: "Retry same transfer" }).click();
  await expect(
    page.getByText("Transfer committed", { exact: true }),
  ).toBeVisible();
  await page.unroute("**/api/transactions");
  const balance = await page.request.get(`/api/accounts/balance/${from}`);
  expect((await balance.json()).balancePaise).toBe(89971);
  const recipient = await page.request.get(`/api/accounts/balance/${to}`);
  expect((await recipient.json()).balancePaise).toBe(10029);
  await page
    .getByRole("link", { name: "View transaction", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Paired ledger entries" }),
  ).toBeVisible();
  expect(await page.locator(".ledger-entry").count()).toBe(2);
  await page.goto(`/accounts/${from}`);
  await page.getByLabel("Direction", { exact: true }).selectOption("outgoing");
  await page.getByLabel("Transaction ID", { exact: true }).fill(savedId);
  await page.getByRole("button", { name: "Apply filters" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: "Generate summary" }).click();
  await expect(
    page.getByRole("link", { name: "Download CSV statement" }),
  ).toBeVisible();
  await page.goto("/transfer");
  await page.getByLabel("From account", { exact: true }).selectOption(from);
  await page.getByLabel("Destination account ID", { exact: true }).fill(to);
  await page.getByLabel("Amount in rupees", { exact: true }).fill("999999");
  await page
    .getByRole("button", { name: "Review transfer", exact: true })
    .click();
  await page
    .getByRole("button", { name: "Confirm transfer", exact: true })
    .click();
  await expect(page.getByRole("alert")).toContainText("enough available funds");
  await admin.getByRole("tab", { name: "Transactions", exact: true }).click();
  await admin.getByLabel("Monitor transaction ID").fill(savedId);
  await admin.getByRole("button", { name: "Filter monitoring" }).click();
  await expect(admin.locator("tbody tr")).toHaveCount(1);
  await admin.getByRole("button", { name: "Review transaction" }).click();
  await admin
    .getByLabel("Reversal reason")
    .fill("Private fictional browser correction");
  await admin.getByRole("button", { name: "Review full reversal" }).click();
  await admin.getByRole("button", { name: "Confirm action" }).click();
  await expect(
    admin
      .getByRole("status")
      .filter({ hasText: "Compensating reversal committed" }),
  ).toBeVisible();
  await page.goto(`/transactions/${savedId}`);
  await expect(page.locator(".transaction-detail-top .status")).toHaveText(
    "REVERSED",
  );
  expect(await page.locator("body").innerText()).not.toContain(
    "Private fictional browser correction",
  );
  expect(
    (await (await page.request.get(`/api/accounts/balance/${from}`)).json())
      .balancePaise,
  ).toBe(100000);
  expect(
    (await (await page.request.get(`/api/accounts/balance/${to}`)).json())
      .balancePaise,
  ).toBe(0);
  await admin.getByRole("tab", { name: "Reconciliation", exact: true }).click();
  await expect(
    admin.getByRole("heading", { name: "Journal and balances reconcile" }),
  ).toBeVisible();
  await admin.getByRole("tab", { name: "Audit timeline", exact: true }).click();
  await expect(
    admin.getByText("TRANSACTION REVERSED", { exact: true }),
  ).toBeVisible();
  mkdirSync("artifacts", { recursive: true });
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Hello, Fictional." }),
  ).toBeVisible();
  await page.screenshot({
    path: "artifacts/customer-desktop.png",
    fullPage: true,
  });
  await admin.screenshot({ path: "artifacts/admin-audit.png", fullPage: true });
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Good to see you again." }),
  ).toBeVisible();
  await adminContext.close();
});
test("mobile session restoration, revoked-session handling and ordinary admin denial", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, "customer.e2e@example.test");
  await page.reload();
  await expect(page.getByRole("heading", { name: /Hello,/ })).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.goto("/admin");
  await expect(page.getByRole("alert")).toContainText("System permission");
  expect((await page.request.get("/api/reconciliation")).status()).toBe(403);
  await page.goto("/");
  mkdirSync("artifacts", { recursive: true });
  await page.screenshot({
    path: "artifacts/customer-mobile.png",
    fullPage: true,
  });
  await page.request.post("/api/auth/logout");
  await page
    .getByRole("navigation", { name: "Main navigation" })
    .getByRole("link", { name: "Make a transfer" })
    .click();
  await expect(
    page.getByRole("heading", { name: "Good to see you again." }),
  ).toBeVisible();
});
