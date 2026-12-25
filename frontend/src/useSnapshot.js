import { useEffect, useState } from "react";
import { requestJSON } from "./api.js";

// undefined while loading, null on failure. Never show a result from another revision.
export default function useSnapshot(url, checkedAt) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    requestJSON(url, { signal: controller.signal })
      .catch(() => null)
      .then((data) => {
        if (!controller.signal.aborted) setResult({ url, checkedAt, attempt, data });
      });
    return () => controller.abort();
  }, [url, checkedAt, attempt]);

  const current = result?.url === url && result.checkedAt === checkedAt && result.attempt === attempt;
  return { data: current ? result.data : undefined, retry: () => setAttempt((n) => n + 1) };
}
