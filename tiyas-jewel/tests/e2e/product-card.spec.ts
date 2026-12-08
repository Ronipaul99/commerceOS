import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";

test("shared cards support image controls, quick view, size availability and verified cart selection", async ({
  page,
  request,
}, info) => {
  test.skip(info.project.name.startsWith("admin"));
  await page.goto("/shop?category=rings");
  const card = page.locator(".tj-product-card").filter({
    has: page.getByRole("heading", {
      name: "Sculpted Band Ring",
      exact: true,
    }),
  });
  await expect(card).toBeVisible();
  const media = await card.locator(".tj-pc-media").boundingBox();
  expect(media!.width / media!.height).toBeCloseTo(1.045, 2);
  await expect(card.locator(".tj-pc-attributes")).toHaveCount(0);
  await expect(card).not.toContainText("Not specified");
  const actions = card.locator(".tj-pc-actions");
  const addToBag = actions.getByRole("button", {
    name: "Add to Bag: Sculpted Band Ring",
    exact: true,
  });
  await expect(addToBag).toHaveText("Add to Bag");
  await card
    .getByRole("button", {
      name: "Show image 2 of Sculpted Band Ring",
      exact: true,
    })
    .click();
  await expect(
    card.getByRole("button", {
      name: "Show image 2 of Sculpted Band Ring",
      exact: true,
    }),
  ).toHaveAttribute("aria-pressed", "true");
  const trigger = card.getByRole("button", {
    name: "Quick View Sculpted Band Ring",
    exact: true,
  });
  await addToBag.click();
  const dialog = page.getByRole("dialog", {
    name: "Quick view: Sculpted Band Ring",
    exact: true,
  });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByRole("button", {
      name: "Choose options for Sculpted Band Ring",
      exact: true,
    }),
  ).toBeDisabled();
  await dialog
    .getByLabel("Size or option")
    .selectOption({ label: "Size 14 / Out of stock" });
  await expect(dialog.locator(".tj-pc-price")).toContainText("3,350.00");
  await expect(dialog.locator(".tj-pc-sku")).toContainText("DEV-RING-14");
  await expect(
    dialog.getByRole("button", {
      name: "Add Sculpted Band Ring to bag",
      exact: true,
    }),
  ).toBeDisabled();
  await dialog.getByLabel("Size or option").selectOption({ label: "Size 16" });
  await expect(dialog.locator(".tj-pc-price")).toContainText("3,450.00");
  await expect(dialog.locator(".tj-pc-sku")).toContainText("DEV-RING-16");
  expect(
    await dialog.evaluate(
      (element) => element.scrollWidth <= element.clientWidth,
    ),
  ).toBe(true);
  await mkdir("output/playwright/product-cards", { recursive: true });
  await page.screenshot({
    path: `output/playwright/product-cards/quick-view-${info.project.name}.png`,
  });
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await expect(addToBag).toBeFocused();
  await trigger.click();
  await expect(dialog).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(trigger).toBeFocused();
  await addToBag.click();
  const bag = page.getByRole("dialog", { name: "Your bag.", exact: true });
  await expect(bag).toContainText("Size 16");
  await expect(bag.locator(".cart-summary strong")).toContainText("3,450.00");
  await page.keyboard.press("Escape");
  await card
    .getByRole("button", {
      name: "Save Sculpted Band Ring to wishlist",
      exact: true,
    })
    .click();
  await page.goto("/wishlist");
  await expect(page.locator(".tj-product-card")).toHaveCount(1);
  await expect(page.locator(".tj-product-card")).toBeVisible();
  await expect(
    page.getByRole("button", {
      name: "Quick View Sculpted Band Ring",
      exact: true,
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: `output/playwright/product-cards/wishlist-${info.project.name}.png`,
    fullPage: true,
  });

  await page.goto("/shop?category=earrings");
  const offer = page.locator(".tj-product-card").filter({
    has: page.getByRole("heading", { name: "The Everyday Hoops", exact: true }),
  });
  await expect(offer.locator(".tj-pc-badge")).toHaveText("18% OFF");
  await expect(offer.locator(".tj-pc-discount")).toHaveText("18% OFF");
  await expect(offer.locator(".tj-pc-price del")).toHaveText("₹1,590");
  const saleButton = offer.getByRole("button", {
    name: "Add to Bag: The Everyday Hoops",
  });
  await expect(saleButton).toHaveText("Add to Bag");
  const button = await saleButton.boundingBox();
  const price = await offer.locator(".tj-pc-price").boundingBox();
  if (info.project.name === "mobile") {
    expect(button!.y).toBeGreaterThan(price!.y);
  } else {
    expect(button!.x).toBeGreaterThanOrEqual(price!.x + price!.width);
  }
  const response = await request.get("/api/v1/products/everyday-hoops");
  expect(response.ok()).toBeTruthy();
  const { ratingSummary } = (await response.json()).data;
  const rating = offer.locator(".tj-pc-rating");
  if (ratingSummary) {
    await expect(rating.locator(".tj-pc-stars > span")).toHaveCount(5);
    await expect(rating).toContainText(ratingSummary.value.toFixed(1));
    await expect(rating).toContainText(
      ratingSummary.count.toLocaleString("en-IN"),
    );
  } else {
    await expect(rating).toHaveText("Not yet rated");
    await expect(rating.locator(".tj-pc-stars-empty svg")).toHaveCount(5);
  }
  await offer.screenshot({
    path: `output/playwright/product-cards/offer-${info.project.name}.png`,
  });
});
