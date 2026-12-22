import { useEffect, useState } from "react";
import { requestJSON } from "./api.js";

export default function useReplacementBudget(purchasePrice, currentPrice, bank) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const requestKey = purchasePrice == null || currentPrice == null
    ? null : `${attempt}:${purchasePrice}:${currentPrice}:${bank}`;

  useEffect(() => {
    if (requestKey === null) return;
    const controller = new AbortController();

    async function load() {
      try {
        const data = await requestJSON("/api/transfer-budget/", {
          method: "POST",
          body: { purchase_price: purchasePrice, current_price: currentPrice, bank: bank ?? 0 },
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setResult({ requestKey, data });
      } catch {
        if (!controller.signal.aborted) setResult({ requestKey, error: true });
      }
    }

    load();
    return () => controller.abort();
  }, [purchasePrice, currentPrice, bank, requestKey]);

  const current = requestKey !== null && result?.requestKey === requestKey ? result : null;
  return {
    sellingPrice: current?.data?.selling_price ?? null,
    budget: bank == null ? null : current?.data?.replacement_budget ?? null,
    loading: requestKey !== null && current === null,
    error: Boolean(current?.error),
    retry: () => setAttempt(count => count + 1),
  };
}
