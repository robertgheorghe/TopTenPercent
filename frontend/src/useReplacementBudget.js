import { useEffect, useState } from "react";

export default function useReplacementBudget(purchasePrice, currentPrice, bank) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const body = purchasePrice == null || currentPrice == null ? null : JSON.stringify({
    purchase_price: purchasePrice,
    current_price: currentPrice,
    // A missing bank still allows the sale price to be calculated.
    bank: bank ?? 0,
  });
  const requestKey = body === null ? null : `${attempt}:${body}`;

  useEffect(() => {
    if (requestKey === null) return;
    const controller = new AbortController();

    async function load() {
      try {
        const response = await fetch("/api/transfer-budget/", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body,
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!response.ok) throw new Error("Budget request failed");
        const data = await response.json();
        if (!controller.signal.aborted) setResult({ requestKey, data });
      } catch {
        if (!controller.signal.aborted) setResult({ requestKey, error: true });
      }
    }

    load();
    return () => controller.abort();
  }, [body, requestKey]);

  const current = requestKey !== null && result?.requestKey === requestKey ? result : null;
  return {
    sellingPrice: current?.data?.selling_price ?? null,
    budget: bank == null ? null : current?.data?.replacement_budget ?? null,
    loading: requestKey !== null && current === null,
    error: Boolean(current?.error),
    retry: () => setAttempt(count => count + 1),
  };
}
