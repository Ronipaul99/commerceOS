import type { Metadata } from "next";
import { OrderStatusPage } from "@/features/checkout/order-status-page";

export const metadata: Metadata = {
  title: "Order status",
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function Page() {
  return <OrderStatusPage />;
}
