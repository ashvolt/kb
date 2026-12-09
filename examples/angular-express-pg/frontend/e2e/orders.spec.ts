import { test, expect } from "@playwright/test";

test.describe("orders", () => {
  test.use({ storageState: "playwright/.auth/customer.json" });

  test("place an order", async ({ page }) => {
    await page.goto("/orders");
    await page.getByRole("link", { name: "New order" }).click();
    await expect(page).toHaveURL("/orders/new");
    await page.getByLabel("Customer email").fill("customer@example.com");
    await page.getByLabel("Quantity").fill("2");
    const created = page.waitForResponse((r) => r.url().includes("/api/orders") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Create order" }).click();
    await created;
    await expect(page).toHaveURL(/\/orders\/\d+/);
  });

  test("cancel an order", async ({ page }) => {
    await page.goto("/orders");
    await page.getByRole("button", { name: "Cancel" }).first().click();
    await expect(page.getByText("cancelled")).toBeVisible();
  });
});

test("sign in", async ({ page }) => {
  await page.goto("/login");
  await page.getByPlaceholder("Email").fill(process.env.E2E_EMAIL ?? "");
  await page.getByPlaceholder("Password").fill(process.env.E2E_PASSWORD ?? "");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL("/orders");
});
