export function toTenths(value) {
  // Combine decimal digits before converting to a number to avoid rounding.
  if (!/^(?:\d+(?:\.\d)?|\.\d)$/.test(value)) return NaN;
  const [millions, tenths = "0"] = value.split(".");
  return Number(millions + tenths);
}

export function toMillions(tenths) {
  const digits = String(tenths).padStart(2, "0");
  return `${digits.slice(0, -1)}.${digits.slice(-1)}`;
}

export function formatPrice(tenths) {
  return `£${toMillions(tenths)}m`;
}
