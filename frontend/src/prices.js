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

export function amountError(value, minimum) {
  const amount = toTenths(value.trim());
  if (Number.isInteger(amount) && amount >= minimum && amount <= 2_147_483_647) return "";
  return minimum === 0
    ? "Enter zero or a positive amount with up to one decimal place."
    : "Enter a positive amount with up to one decimal place.";
}

export function priceLabel(amount) {
  return amount == null ? "Unavailable" : `£${toMillions(amount)}m`;
}
