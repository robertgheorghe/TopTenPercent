import "./fixture-difficulty.css";

export function FixtureDifficulty({ value }) {
  const label = value == null ? "FPL difficulty unavailable" : `FPL difficulty ${value} out of 5`;
  return (
    <abbr className="fixture-difficulty" data-rating={value} title={label} aria-label={label}>
      {value ?? "–"}
    </abbr>
  );
}

export function DifficultyKey() {
  return <p className="difficulty-key">FPL difficulty · 1 easiest to 5 hardest</p>;
}
