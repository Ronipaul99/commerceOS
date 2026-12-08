import { test, expect, type Page, type BrowserContext } from "@playwright/test";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
test.skip(
  process.env.EXPERIENCE_E2E !== "true",
  "Uses an explicitly isolated API, test email transport and database.",
);
const fixturePath = "output/verification/customer-experience-browser.json";
function fixtures() {
  return JSON.parse(readFileSync(fixturePath, "utf8")) as {
    email: string;
    password: string;
    slug: string;
    productId: string;
    assetId: string;
  };
}
let savedAuth: {
  cookies: Awaited<ReturnType<BrowserContext["cookies"]>>;
  csrf: string;
} | null = null;
async function login(context: BrowserContext) {
  if (savedAuth) {
    await context.addCookies(savedAuth.cookies);
    return savedAuth.csrf;
  }
  const f = fixtures();
  if (!f.email.endsWith("@example.test"))
    throw Error("Only isolated test credentials are permitted");
  const response = await context.request.post("/api/v1/admin/login", {
    data: { email: f.email, password: f.password },
  });
  expect(response.status()).toBe(200);
  const csrf = (await response.json()).data.csrfToken as string;
  savedAuth = { cookies: await context.cookies(), csrf };
  return csrf;
}
async function noOverflow(page: Page) {
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
}
async function capture(page: Page, name: string) {
  mkdirSync("output/playwright", { recursive: true });
  const path = `output/playwright/experience-${name}-${page.viewportSize()!.width}.png`;
  await page.evaluate(async () => {
    await document.fonts.ready;
    (document.activeElement as HTMLElement | null)?.blur();
    window.scrollTo({ top: 0, behavior: "instant" });
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  const session = await page.context().newCDPSession(page);
  try {
    const result = await session.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: {
        x: 0,
        y: 0,
        width: page.viewportSize()!.width,
        height: Math.ceil(
          await page
            .locator("body")
            .evaluate((e) => e.getBoundingClientRect().height),
        ),
        scale: 1,
      },
    });
    writeFileSync(path, Buffer.from(result.data, "base64"));
  } finally {
    await session.detach();
  }
}
test("happy customers, email-verified guest feedback and moderation privacy", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/happy-customers");
  await expect(
    page.getByRole("heading", { name: "Our Happy Customers", exact: true }),
  ).toBeVisible();
  await expect(page.locator(".experience-review").first()).toBeVisible();
  await noOverflow(page);
  await capture(page, "happy-customers");
  const email = `qa-review-${randomUUID()}@example.test`;
  await page.getByLabel("Email", { exact: true }).fill(email);
  await page
    .getByRole("button", { name: "Send verification code", exact: true })
    .click();
  await expect(page.getByLabel("Email verification code")).toBeFocused();
  const { code } = JSON.parse(
    readFileSync("output/verification/customer-experience-code.json", "utf8"),
  );
  await page.getByLabel("Email verification code").fill(code);
  await page.getByRole("button", { name: "Verify email", exact: true }).click();
  await expect(page.getByLabel("Public display name")).toBeFocused();
  await page.getByLabel("Public display name").fill("QA New Customer");
  await page.getByRole("radio", { name: "4", exact: true }).check();
  await page
    .getByLabel("Review title (optional)")
    .fill("QA browser submission");
  await page
    .getByLabel("Your experience", { exact: true })
    .fill(
      "An isolated browser verification submission for the feedback workflow.",
    );
  await page.getByRole("checkbox", { name: /I agree to publish/ }).check();
  await page
    .getByRole("button", { name: "Submit for review", exact: true })
    .click();
  await expect(
    page.getByRole("status").filter({ hasText: "submitted for moderation" }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "QA browser submission" }),
  ).toHaveCount(0);
  expect(errors).toEqual([]);
});
test("owner coupon creation and administration screens", async ({
  page,
  context,
}) => {
  await login(context);
  await page.goto("/admin/coupons");
  await expect(
    page.getByRole("heading", { name: "Coupons", exact: true }),
  ).toBeVisible();
  await page.getByRole("link", { name: "Create coupon", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Create coupon", exact: true }),
  ).toBeVisible();
  const code = `QA_${randomUUID().slice(0, 8).toUpperCase()}`;
  await page.getByLabel("Coupon code", { exact: true }).fill(code);
  await page
    .getByLabel("Description", { exact: true })
    .fill("Isolated browser test offer");
  await page.getByLabel("Discount value (₹ or %)", { exact: true }).fill("100");
  await page
    .getByLabel("Starts (IST)", { exact: true })
    .fill("2026-01-01T00:00");
  await page.getByLabel("Ends (IST)", { exact: true }).fill("2027-12-31T23:59");
  await page.getByRole("checkbox", { name: "Enabled", exact: true }).check();
  await noOverflow(page);
  await capture(page, "coupon-form");
  await page.getByRole("button", { name: "Save coupon", exact: true }).click();
  await expect(page.getByRole("row").filter({ hasText: code })).toBeVisible();
  await page.goto("/admin/reviews");
  await expect(
    page.getByRole("heading", { name: "Customer Reviews", exact: true }),
  ).toBeVisible();
  await capture(page, "admin-reviews");
  await noOverflow(page);
  await page.goto("/admin/content?tab=reels");
  await expect(page).toHaveURL(/tab=homepage&section=reels/);
  await expect(
    page.getByRole("heading", { name: "Edit Shop Our Reels", exact: true }),
  ).toBeVisible();
  await noOverflow(page);
  await capture(page, "reels-editor");
});
test("guest checkout validates core fields and applies backend coupon totals", async ({
  page,
  context,
}) => {
  const f = fixtures(),
    csrf = await login(context),
    code = `QA_${randomUUID().slice(0, 8).toUpperCase()}`;
  const created = await context.request.post("/api/v1/admin/coupons", {
    headers: { "x-csrf-token": csrf },
    data: {
      code,
      type: "FIXED",
      value: 10000,
      active: true,
      startsAt: "2026-01-01T00:00:00Z",
      endsAt: "2027-12-31T23:59:00Z",
    },
  });
  expect(created.status()).toBe(200);
  await context.clearCookies();
  await page.goto(`/products/${f.slug}`);
  await page.getByRole("link", { name: "Reviews & ratings" }).click();
  await expect(page).toHaveURL(/#customer-reviews$/);
  await expect(
    page.getByRole("heading", { name: "QA Silver Statement Set", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Customer reviews & ratings", exact: true }),
  ).toBeVisible();
  await noOverflow(page);
  await capture(page, "product-reviews");
  await page.getByRole("button", { name: "Add to bag", exact: true }).click();
  await page.goto("/checkout");
  await expect(page.getByLabel("Coupon code", { exact: true })).toBeVisible();
  await page.locator('[name="pinCode"]').fill("700001");
  await expect(
    page.getByRole("button", { name: "Continue to payment", exact: true }),
  ).toBeEnabled();
  await page
    .getByRole("button", { name: "Continue to payment", exact: true })
    .click();
  await expect(
    page.getByText("Please check the highlighted details.", { exact: true }),
  ).toBeVisible();
  await page.locator('[name="fullName"]').fill("QA Guest");
  await page
    .locator('[name="email"]')
    .fill(`qa-checkout-${randomUUID()}@example.test`);
  await page.locator('[name="mobile"]').fill("+91 98765 43210");
  await page.locator('[name="line1"]').fill("12 Lake Road, QA fixture");
  await page.locator('[name="city"]').fill("Kolkata");
  await page.locator('[name="state"]').selectOption("West Bengal");
  await page.getByLabel("Coupon code", { exact: true }).fill("INVALID_QA_CODE");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(
    page.getByText("Coupon could not be applied", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await page.getByLabel("Coupon code", { exact: true }).fill(code);
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(
    page.getByText(`Applied: ${code}`, { exact: true }),
  ).toBeVisible();
  await page.getByRole("radio", { name: /Cash on delivery/i }).check();
  await expect(
    page.getByRole("button", {
      name: "Place cash on delivery order",
      exact: true,
    }),
  ).toBeEnabled();
  await noOverflow(page);
  await capture(page, "checkout-coupon");
  await page
    .getByRole("button", { name: "Place cash on delivery order", exact: true })
    .click();
  await expect(page).toHaveURL(/order-confirmation#/);
  await expect(
    page.getByRole("heading", { name: "Order Confirmed!", exact: true }),
  ).toBeVisible();
  const token = new URL(page.url()).hash.slice(1);
  const saved = await context.request.post("/api/v1/orders/confirmation", {
    data: { token },
  });
  expect(saved.status()).toBe(200);
  expect((await saved.json()).data).toMatchObject({
    accepted: true,
    paymentStatus: "COD_PENDING",
    discountPaise: 10000,
    couponCode: code,
    totalPaise: 239000,
  });
});

test("homepage shops by matching occasion, collection, and jewellery type", async ({
  page,
  request,
}) => {
  const { slug } = fixtures();
  const product = (await (await request.get(`/api/v1/products/${slug}`)).json()).data;
  await page.goto("/");
  await page.getByRole("link", { name: /Bridal Collection/ }).click();
  await expect(page).toHaveURL(/\/shop\?tag=bridal$/);
  await expect(page.locator(".results-count")).toHaveText("1 piece");
  await expect(page.locator(".product-card h3").getByRole("link", { name: product.name })).toBeVisible();

  await page.goto("/");
  await page.locator(".tj-quick-collections").getByRole("link", { name: /Premium Kundan/ }).click();
  await expect(page).toHaveURL(/\/collections\/premium-kundan\?match=catalog$/);
  await expect(page.locator(".product-card h3").getByRole("link", { name: product.name })).toBeVisible();

  await page.goto("/");
  await page.getByRole("navigation", { name: "Jewellery types" })
    .getByRole("link", { name: product.category.name, exact: true }).click();
  await expect(page).toHaveURL(`/shop/${product.category.slug}`);
  await expect(page.locator(".product-card h3").getByRole("link", { name: product.name })).toBeVisible();
  await noOverflow(page);
});

test("Homepage CMS publishes a Reel with just its name and Instagram link", async ({
  page,
  context,
}) => {
  await login(context);
  const suffix = randomUUID().slice(0, 5),
    title = `QA styling reel ${suffix}`,
    instagramUrl = `https://www.instagram.com/reel/TiyasQA${suffix}/`;
  await page.route(instagramUrl, (route) =>
    route.fulfill({ contentType: "text/html", body: "<p>Instagram Reel fixture</p>" }),
  );
  const editorUrl = "/admin/content?tab=homepage&section=reels";
  await page.goto("/admin/content?tab=banners");
  await expect(page.getByRole("heading", { name: "Homepage Sections" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Shop Our Reels/ })).toHaveCount(0);
  await page.goto("/admin/content?tab=homepage");
  await page.getByRole("button", { name: /Shop Our Reels/ }).click();
  const index = (await page.getByLabel("Reel name", { exact: true }).count()) + 1;
  await page.getByRole("button", { name: "Add reel", exact: true }).click();
  const fields = page.getByRole("group", { name: `Reel ${index}`, exact: true });
  await expect(fields.locator("input")).toHaveCount(2);
  await fields.getByLabel("Reel name").fill(title);
  await fields.getByLabel("Instagram Reel link").fill("https://example.com/reel/fake/");
  await page.getByRole("button", { name: "Save as Draft", exact: true }).click();
  await expect(page.getByText(/Enter an HTTPS Instagram Reel link/)).toBeVisible();
  await fields
    .getByLabel("Instagram Reel link")
    .fill(instagramUrl + "?igsh=fixture");
  await fields.screenshot({
    path: `output/playwright/experience-homepage-reel-editor-${page.viewportSize()!.width}.png`,
  });
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page).toHaveURL(/\/admin-preview/);
  const linkName = `Watch ${title} on Instagram`;
  await expect(page.getByRole("link", { name: linkName, exact: true })).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("link", { name: linkName, exact: true })).toHaveCount(0);
  await page.goto(editorUrl);
  await expect(fields.getByLabel("Reel name")).toHaveValue(title);
  await page.getByRole("button", { name: "Publish Changes", exact: true }).click();
  await expect(page.getByText("Changes published. Your website is updated.")).toBeVisible();
  await page.goto("/");
  const section = page.getByRole("region", { name: "Shop Our Reels", exact: true });
  await expect(section.getByRole("heading", { name: "Jewellery in Motion" })).toBeVisible();
  await expect(section.getByRole("link", { name: "Watch More Reels on Instagram" })).toHaveAttribute("href", "https://www.instagram.com/tiyasjewel/reels/");
  const open = section.getByRole("link", {
    name: linkName,
    exact: true,
  });
  await expect(open).toHaveAttribute("href", instagramUrl);
  await open.scrollIntoViewIfNeeded();
  const rail = section.getByRole("list", { name: "Instagram Reels" });
  const offset = await rail.evaluate((track) => {
    const bounds = track.getBoundingClientRect();
    const first = track.firstElementChild!.getBoundingClientRect();
    const last = track.lastElementChild!.getBoundingClientRect();
    return Math.abs(first.left + last.right - bounds.left - bounds.right) / 2;
  });
  expect(offset).toBeLessThanOrEqual(1);
  await noOverflow(page);
  await section.screenshot({ path: `output/playwright/experience-reel-links-${page.viewportSize()!.width}.png` });
  await open.click();
  await expect(page).toHaveURL(instagramUrl);
  await expect(page.getByText("Instagram Reel fixture")).toBeVisible();
  await page.goto(editorUrl);
  await fields.getByRole("button", { name: `Remove reel ${index}`, exact: true }).click();
  await page.getByRole("button", { name: "Publish Changes", exact: true }).click();
  await expect(page.getByText("Changes published. Your website is updated.")).toBeVisible();
  await page.goto("/");
  await expect(page.getByRole("link", { name: linkName, exact: true })).toHaveCount(0);
});

test("homepage Reel carousel navigates published covers with arrows and pagination", async ({ page, context }) => {
  const csrf = await login(context);
  const { assetId, productId } = fixtures();
  const suffix = randomUUID().slice(0, 5);
  const reelIds: string[] = [];
  for (let position = 0; position < 6; position++) {
    const result = await context.request.post("/api/v1/admin/content/reels", {
      headers: { "x-csrf-token": csrf },
      data: {
        title: `Reel collection ${position + 1}`,
        instagramUrl: `https://www.instagram.com/reel/TiyasQA${suffix}${position}/`,
        transcript: "A display of jewellery in the isolated storefront test.",
        posterId: assetId,
        productIds: [productId],
        rightsConfirmed: true,
        published: true,
        position,
      },
    });
    expect(result.ok(), await result.text()).toBeTruthy();
    reelIds.push((await result.json()).data.id);
  }
  const current = await context.request.get("/api/v1/admin/content/homepage");
  expect(current.ok()).toBeTruthy();
  const version = (await current.json()).data?.version ?? 0;
  const publish = await context.request.post("/api/v1/admin/content/homepage/publish", {
    headers: { "x-csrf-token": csrf },
    data: {
      version,
      published: true,
      value: {
        type: "homepage",
        content: { sections: [{ id: "reels", kind: "reels", title: "Shop Our Reels", recordIds: reelIds }] },
      },
    },
  });
  expect(publish.ok(), await publish.text()).toBeTruthy();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const section = page.getByRole("region", { name: "Shop Our Reels", exact: true });
  const next = section.getByRole("button", { name: "Next reels" });
  const previous = section.getByRole("button", { name: "Previous reels" });
  await expect(section.getByRole("listitem")).toHaveCount(6);
  await expect(section.getByRole("button", { name: "Show reel page 1" })).toHaveAttribute("aria-current", "true");
  const rail = section.getByRole("list", { name: "Instagram Reels" });
  const visible = await rail.evaluate((track) => {
    const bounds = track.getBoundingClientRect();
    return [...track.children].filter((card) => {
      const item = card.getBoundingClientRect();
      return item.left >= bounds.left - 1 && item.right <= bounds.right + 1;
    }).length;
  });
  const width = page.viewportSize()!.width;
  expect(visible).toBe(width >= 1600 ? 5 : width >= 768 ? 4 : 3);
  await rail.scrollIntoViewIfNeeded();
  await expect(section.getByRole("listitem").first()).toBeInViewport();
  await noOverflow(page);
  await section.screenshot({ path: `output/playwright/experience-reels-redesign-${page.viewportSize()!.width}.png` });
  await next.click();
  await expect(section.getByRole("button", { name: "Show reel page 2" })).toHaveAttribute("aria-current", "true");
  await previous.click();
  await expect(section.getByRole("button", { name: "Show reel page 1" })).toHaveAttribute("aria-current", "true");
  await rail.press("ArrowRight");
  await expect(section.getByRole("button", { name: "Show reel page 2" })).toHaveAttribute("aria-current", "true");
  await section.getByRole("button", { name: "Show reel page 1" }).click();
  await expect(previous).toBeDisabled();
  const clear = await context.request.post("/api/v1/admin/content/homepage/publish", {
    headers: { "x-csrf-token": csrf },
    data: {
      version: (await publish.json()).data.version,
      published: true,
      value: {
        type: "homepage",
        content: { sections: [{ id: "reels", kind: "reels", title: "Shop Our Reels", reelLinks: [] }] },
      },
    },
  });
  expect(clear.ok(), await clear.text()).toBeTruthy();
});

test("Homepage CMS accepts a Google reviewer photo URL and falls back to initials", async ({
  page,
  context,
}) => {
  await login(context);
  const suffix = randomUUID().slice(0, 5);
  const reviewer = `QA Reviewer ${suffix}`;
  const photoUrl = `https://lh3.googleusercontent.com/a-/TiyasQA${suffix}=w72-h72-p-rp`;
  let photoAvailable = true;
  await page.route(photoUrl, (route) =>
    photoAvailable
      ? route.fulfill({
          contentType: "image/svg+xml",
          body: '<svg xmlns="http://www.w3.org/2000/svg" width="72" height="72"><rect width="72" height="72" fill="#a44360"/></svg>',
        })
      : route.fulfill({ status: 404 }),
  );

  const openReviews = async () => {
    await page.goto("/admin/content?tab=homepage");
    await page.getByRole("button", { name: /Customer Reviews Featured Google reviews/ }).click();
  };
  await openReviews();
  const enabled = page.getByRole("switch", { name: "Show selected item" });
  await enabled.check();
  const form = page.locator("form").filter({ has: page.getByRole("heading", { name: "Add a Google review" }) });
  await form.getByLabel("Google review link", { exact: true }).fill(`https://maps.app.goo.gl/TiyasQA${suffix}`);
  await form.getByText("Review details (optional)", { exact: true }).click();
  await form.getByLabel("Reviewer name").fill(reviewer);
  await form.getByLabel("Original review").fill("An isolated test review for the Tiyas Jewel homepage.");
  await form.getByLabel("Review rating").selectOption("5");
  await expect(form.locator('input[type="file"]')).toHaveCount(0);
  const photo = form.getByLabel("Google reviewer photo URL (optional)");
  await photo.fill("https://lh3.googleusercontent.com.example.org/a-/invalid");
  await form.getByRole("button", { name: "Add review link" }).click();
  await expect(form.getByRole("alert")).toContainText("Enter an HTTPS Google reviewer photo URL");
  await photo.fill(photoUrl);
  await photo.press("Tab");
  await expect(form.getByRole("alert")).toHaveCount(0);
  const preview = form.getByAltText("Reviewer photo preview");
  await expect(preview).toHaveAttribute("src", photoUrl);
  await expect.poll(() => preview.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(72);
  await form.screenshot({ path: `output/playwright/experience-google-photo-cms-${page.viewportSize()!.width}.png` });
  await form.getByRole("button", { name: "Add review link" }).click();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page).toHaveURL(/\/admin-preview/);
  const card = page.locator(".tj-google-review-card").filter({ hasText: reviewer });
  await expect(card.locator("img")).toHaveAttribute("src", photoUrl);
  await page.goto("/");
  await expect(card).toHaveCount(0);
  await openReviews();
  await page.getByRole("button", { name: "Publish Changes", exact: true }).click();
  await expect(page.getByText("Changes published. Your website is updated.")).toBeVisible();
  await page.goto("/");
  await card.scrollIntoViewIfNeeded();
  await expect.poll(() => card.locator("img").evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(72);
  await card.screenshot({ path: `output/playwright/experience-google-photo-card-${page.viewportSize()!.width}.png` });
  photoAvailable = false;
  await page.reload();
  await card.scrollIntoViewIfNeeded();
  await expect(card.locator(".tj-review-initials")).toHaveText("QR");
  await openReviews();
  await page.getByRole("button", { name: `Remove ${reviewer}`, exact: true }).click();
  await page.getByRole("button", { name: "Publish Changes", exact: true }).click();
  await expect(page.getByText("Changes published. Your website is updated.")).toBeVisible();
});
