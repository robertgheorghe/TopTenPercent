export async function requestJSON(url, { method = "GET", body, signal, timeout = 10000 } = {}) {
  const deadline = AbortSignal.timeout(timeout);
  const response = await fetch(url, {
    method,
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    ...(body == null ? {} : {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  });
  const data = await response.json();
  if (!response.ok) {
    const error = new Error("Request failed");
    error.detail = data.detail;
    error.usedChips = data.used_chips;
    throw error;
  }
  return data;
}
