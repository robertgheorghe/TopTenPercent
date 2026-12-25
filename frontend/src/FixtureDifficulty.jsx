import "./fixture-difficulty.css";

export function FixtureDifficulty({ value }) {
  const level = [null, "Easy", "Easy", "Average", "Hard", "Hard"][value];
  const label = level ? `${level} fixture` : "FPL difficulty unavailable";
  return (
    <span className="fixture-difficulty" data-level={level} role="img" title={label} aria-label={label}>
      {!level && "–"}
    </span>
  );
}
