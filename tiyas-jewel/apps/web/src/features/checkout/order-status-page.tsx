"use client";

import { useEffect, useState } from "react";
import { orderStatusCodeSchema } from "@tiyas/shared";
import { checkoutApi } from "@/lib/checkout-client";
import { OrderAccessState, OrderProgress } from "./order-presentation";

type OrderStatus = Awaited<ReturnType<typeof checkoutApi.status>>["data"];

export function OrderStatusPage() {
  const [status, setStatus] = useState<OrderStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  function refresh() {
    setStatus(null);
    setLoading(true);
    setError("");
    setVersion((value) => value + 1);
  }

  useEffect(() => {
    window.addEventListener("hashchange", refresh);
    return () => window.removeEventListener("hashchange", refresh);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        const code = orderStatusCodeSchema.safeParse(
          window.location.hash.slice(1),
        );
        if (!code.success)
          throw new Error("Open the order status link from your receipt.");
        const response = await checkoutApi.status(
          code.data,
          AbortSignal.any([controller.signal, AbortSignal.timeout(20000)]),
        );
        if (!controller.signal.aborted) setStatus(response.data);
      } catch (error) {
        if (!controller.signal.aborted)
          setError(
            error instanceof Error
              ? error.message
              : "Your order status could not be loaded.",
          );
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    })();
    return () => controller.abort();
  }, [version]);

  if (loading || !status)
    return <OrderAccessState loading={loading} error={error} retry={refresh} />;

  return (
    <section className="purchase-page order-result-page">
      <div className="purchase-shell">
        <header className="order-result-hero">
          <div>
            <p className="order-eyebrow">Tiyas Jewel</p>
            <h1>Track your order</h1>
            <p className="order-hero-subtitle">{status.orderNumber}</p>
          </div>
        </header>
        <OrderProgress order={status} onRefresh={refresh} />
      </div>
    </section>
  );
}
