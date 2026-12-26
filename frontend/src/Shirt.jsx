import { TriangleAlert } from "lucide-react";
import { clubs } from "./clubs.js";

const cut =
  "M28 5 Q20 8 12 11 L1 29 13 36 19 28 17 65 Q36 69 55 65 L53 28 59 36 71 29 60 11 Q51 8 44 5 Q36 10 28 5Z";
export function ShirtDefinitions() {
  return (
    <svg width="0" height="0" className="absolute" aria-hidden="true">
      <defs>
        <clipPath id="cut">
          <path d={cut} />
        </clipPath>
        <linearGradient id="knit">
          <stop stopOpacity=".22" />
          <stop offset=".18" stopColor="white" stopOpacity=".12" />
          <stop offset=".26" stopOpacity=".23" />
          <stop offset=".36" stopOpacity=".02" />
          <stop offset=".50" stopColor="white" stopOpacity=".11" />
          <stop offset=".65" stopOpacity="0" />
          <stop offset=".74" stopOpacity=".19" />
          <stop offset=".87" stopColor="white" stopOpacity=".06" />
          <stop offset="1" stopOpacity=".2" />
        </linearGradient>
        <linearGradient id="light" x2="0" y2="1">
          <stop stopColor="white" stopOpacity=".32" />
          <stop offset=".5" stopColor="white" stopOpacity="0" />
          <stop offset="1" stopOpacity=".19" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export default function Shirt({ player, warningTone }) {
  const [, color, accent, sleeve, stripes] = clubs[player.club] ?? ["", "94a3b8", "f1f5f9"];
  const keeper = player.position === 1;
  const base = keeper
    ? ["ARS", "BHA", "CHE", "MCI", "NEW", "SUN", "FUL", "IPS", "COV"].includes(player.club)
      ? "f4cf38"
      : "b389ff"
    : color;
  const trim = keeper ? "242147" : accent;
  const pattern = !keeper && stripes;
  const detail = pattern ? "fff" : trim;
  return (
    <span className="shirt" aria-hidden="true">
      <svg className="kit" aria-hidden="true" viewBox="0 0 72 70">
        <g clipPath="url(#cut)">
          <path d={cut} fill={"#" + base} />
          {pattern && <path stroke={"#" + trim} strokeWidth="6.5" d="M23 5V70M36 5V70M49 5V70" />}
          <path
            fill={"#" + ((!keeper && sleeve) || base)}
            d="M16 9Q21 15 19 31L12 40 0 33 0 5ZM56 9Q51 15 53 31L60 40 72 33 72 5Z"
          />
          <path d="m0 25 16 9m56-9-16 9M26 6q10 17 20 0" stroke={"#" + trim} strokeWidth="3" fill="none" />
          <path d="M12 12 28 6M60 12 44 6" stroke={"#" + detail} strokeWidth="1.5" />
          <path d="M28 4q8 16 16 0" fill="#102238" opacity=".72" />
          <path
            d="M18 44 23 27 21 57 26 47 22 67H17ZM54 44 49 27 51 57 46 47 50 67H55Z"
            fill="#000"
            opacity=".08"
          />
          <path fill={"#" + detail} d="m24 24 6-2-1 2zM41 21h6v4l-3 2-3-2z" />
          <path d="M17 62q19 4 38 0" fill="none" stroke="#000" opacity=".17" />
          <path d={cut} fill="url(#knit)" />
          <path d={cut} fill="url(#light)" />
        </g>
        <path d={cut} stroke="#0b2137" strokeOpacity=".19" fill="none" />
      </svg>
      {warningTone && <TriangleAlert className="shirt-warning" data-availability={warningTone} aria-hidden="true" />}
    </span>
  );
}
