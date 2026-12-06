import { describe, expect, it } from "vitest";
import type { OrderView } from "@tiyas/shared";
import { createOrderReceipt } from "./order-receipt";
const order: OrderView = {
  orderNumber: "TJ-RECEIPT-TEST",
  createdAt: "2026-11-21T10:00:00.000Z",
  completedAt: null,
  customer: {
    fullName: '<img src=x onerror="alert(1)">',
    email: "guest@example.test",
    mobile: "9876543210",
  },
  address: {
    line1: "12 Garden Road",
    line2: "",
    landmark: "",
    city: "Mumbai",
    state: "Maharashtra",
    pinCode: "400001",
    country: "IN",
  },
  items: [
    {
      productId: "test",
      variantId: null,
      slug: "test",
      name: "Jewellery & <script>bad()</script>",
      variant: null,
      sku: "SKU-1",
      image: null,
      concept: false,
      quantity: 2,
      unitPricePaise: 10001,
      lineTotalPaise: 20002,
    },
  ],
  subtotalPaise: 20002,
  shippingPaise: 9900,
  taxPaise: 0,
  discountPaise: 0,
  totalPaise: 29902,
  taxMode: "inclusive",
  taxBps: 0,
  currency: "INR",
  paymentMethod: "ONLINE",
  paymentStatus: "PAID",
  operationalStatus: "NEW",
  accepted: true,
  needsReview: false,
  reservationExpiresAt: null,
  paymentAdapter: "development",
  gatewayOrderId: null,
  keyId: null,
};
describe("Private order receipt", () => {
  it("escapes personal and product data and includes exact snapshot amounts without an access token", () => {
    const receipt = createOrderReceipt({
      ...order,
      confirmationToken: "PRIVATE_TOKEN_MUST_NOT_APPEAR",
    } as OrderView);
    expect(receipt).toContain("&lt;img");
    expect(receipt).toContain("&lt;script&gt;bad()");
    expect(receipt).not.toContain("<img src=x");
    expect(receipt).not.toContain("PRIVATE_TOKEN_MUST_NOT_APPEAR");
    expect(receipt).toContain("₹299.02");
    expect(receipt).toContain("₹100.01");
    expect(receipt).toContain("Not a tax invoice");
    expect(receipt).toContain("no money collected");
  });
  it("describes COD as money due instead of claiming a paid order", () => {
    const receipt = createOrderReceipt({
      ...order,
      paymentMethod: "COD",
      paymentStatus: "COD_PENDING",
    });
    expect(receipt).toContain("payment due on delivery");
    expect(receipt).not.toContain("Online payment verified");
  });
  it("shows the configured GSTIN, recorded tax and discount, and status-only destination", () => {
    const statusUrl = `https://shop.example.test/order-status#TJ-RECEIPT-TEST.${"A".repeat(43)}`;
    const receipt = createOrderReceipt(
      {
        ...order,
        receiptSupplier: { name: "Example & Co", gstin: "19ABCDE1234F1Z5" },
        items: [{ ...order.items[0]!, discountPaise: 1002 }],
        discountPaise: 1002,
        taxMode: "exclusive",
        taxBps: 300,
        taxPaise: 570,
        totalPaise: 29470,
      },
      {
        statusUrl,
        qr: "data:image/png;base64,AAAA",
      },
    );
    expect(receipt).toContain("Example &amp; Co");
    expect(receipt).toContain("19ABCDE1234F1Z5");
    expect(receipt).toContain("₹190.00");
    expect(receipt).toContain("GST (3%)");
    expect(receipt).toContain("₹294.70");
    expect(receipt).toContain(
      "two hundred ninety-four rupees and seventy paise only",
    );
    expect(receipt).toContain(`href="${statusUrl}"`);
    expect(receipt).toContain('src="data:image/png;base64,AAAA"');
    expect(receipt).not.toContain("/order-confirmation");
  });
  it("omits absent seller registration and rejects unrelated receipt links", () => {
    const receipt = createOrderReceipt(order, {
      statusUrl: "https://shop.example.test/order-confirmation#private-token",
    });
    expect(receipt).not.toContain("GSTIN");
    expect(receipt).not.toContain("private-token");
  });
  it("refuses receipts for pending, failed and unaccepted review cases", () => {
    for (const paymentStatus of ["PENDING", "FAILED", "PAID"] as const)
      expect(() =>
        createOrderReceipt({
          ...order,
          paymentStatus,
          accepted: false,
          needsReview: paymentStatus === "PAID",
        }),
      ).toThrow("accepted orders");
  });
});
