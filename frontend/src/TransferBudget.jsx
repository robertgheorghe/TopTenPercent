import { useState } from "react";

const fields = [
  { name: "purchase_price", label: "Purchase price", example: "5.0", minimum: 1 },
  { name: "current_price", label: "Current price", example: "5.4", minimum: 1 },
  { name: "bank", label: "Cash in the bank", example: "0.4", minimum: 0 },
];

function toTenths(value) {
  // Combine decimal digits before converting to a number to avoid rounding.
  if (!/^(?:\d+(?:\.\d)?|\.\d)$/.test(value)) return NaN;
  const [millions, tenths = "0"] = value.split(".");
  return Number(millions + tenths);
}

function formatPrice(tenths) {
  const digits = String(tenths).padStart(2, "0");
  return `£${digits.slice(0, -1)}.${digits.slice(-1)}m`;
}

export default function TransferBudget() {
  const [values, setValues] = useState({ purchase_price: "", current_price: "", bank: "" });
  const [errors, setErrors] = useState({});
  const [result, setResult] = useState(null);
  const [requestError, setRequestError] = useState("");
  const [loading, setLoading] = useState(false);

  function updateValue(event) {
    const { name, value } = event.target;
    setValues({ ...values, [name]: value });
    setErrors({ ...errors, [name]: undefined });
    setResult(null);
    setRequestError("");
  }

  async function calculate(event) {
    event.preventDefault();
    if (loading) return;

    const form = event.currentTarget;
    const amounts = {};
    const nextErrors = {};
    setResult(null);
    setRequestError("");

    for (const { name, minimum } of fields) {
      const value = values[name].trim();
      const amount = toTenths(value);
      if (!value) {
        nextErrors[name] = "Enter an amount.";
      } else if (!Number.isSafeInteger(amount) || amount < minimum) {
        nextErrors[name] = minimum === 0
          ? "Enter zero or a positive amount with up to one decimal place."
          : "Enter a positive amount with up to one decimal place.";
      } else {
        amounts[name] = amount;
      }
    }

    setErrors(nextErrors);
    const firstInvalid = Object.keys(nextErrors)[0];
    if (firstInvalid) {
      form.elements.namedItem(firstInvalid).focus();
      return;
    }

    setLoading(true);
    try {
      const response = await fetch("/api/transfer-budget/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(amounts),
        signal: AbortSignal.timeout(10000),
      });
      if (!response.ok) throw new Error("Transfer budget request failed");

      const data = await response.json();
      if (!Number.isSafeInteger(data.selling_price) || !Number.isSafeInteger(data.replacement_budget)) {
        throw new Error("Invalid transfer budget response");
      }
      setResult(data);
    } catch {
      setRequestError("Couldn’t calculate the transfer budget. Try again.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <section className="calculator" aria-labelledby="transfer-budget-heading">
      <h2 id="transfer-budget-heading">Transfer budget</h2>
      <p id="price-guide">Enter amounts in £ millions, using up to one decimal place.</p>
      <form onSubmit={calculate}>
        <div className="price-fields">
          {fields.map(({ name, label, example }) => (
            <div key={name}>
              <label htmlFor={name}>{label}</label>
              <input
                id={name}
                name={name}
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder={example}
                value={values[name]}
                onChange={updateValue}
                readOnly={loading}
                aria-required="true"
                aria-invalid={Boolean(errors[name])}
                aria-describedby={errors[name] ? `price-guide ${name}-error` : "price-guide"}
              />
              {errors[name] && <p className="error" id={`${name}-error`}>{errors[name]}</p>}
            </div>
          ))}
        </div>
        <button disabled={loading} type="submit">{loading ? "Calculating…" : "Calculate budget"}</button>
      </form>
      {requestError && <p className="error request-error" role="alert">{requestError}</p>}
      <div role="status">
        {result && (
          <dl className="results">
            <div>
              <dt>Selling price</dt>
              <dd>{formatPrice(result.selling_price)}</dd>
            </div>
            <div>
              <dt>Maximum replacement price</dt>
              <dd>{formatPrice(result.replacement_budget)}</dd>
            </div>
          </dl>
        )}
      </div>
    </section>
  );
}
