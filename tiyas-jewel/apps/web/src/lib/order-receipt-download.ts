import type { OrderView } from "@tiyas/shared";
import { createOrderReceipt } from "./order-receipt";

async function receiptLogo() {
  const response = await fetch("/logo/tiyas-jewels-logo-web-optimized.webp");
  if (!response.ok) return undefined;
  const blob = await response.blob();
  return new Promise<string | undefined>((resolve) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve(typeof reader.result === "string" ? reader.result : undefined);
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(blob);
  });
}

export async function downloadOrderReceipt(
  order: OrderView,
  statusUrl?: string,
) {
  const [logo, qr] = await Promise.all([
    receiptLogo().catch(() => undefined),
    statusUrl
      ? import("qrcode").then(({ toDataURL }) =>
          toDataURL(statusUrl, {
            errorCorrectionLevel: "M",
            margin: 4,
            scale: 8,
          }),
        )
      : undefined,
  ]);
  const blob = new Blob([createOrderReceipt(order, { logo, qr, statusUrl })], {
    type: "text/html;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `Tiyas-Jewel-${order.orderNumber.replace(/[^a-z0-9-]/gi, "")}-receipt.html`;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
