import { CalendarDays, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { TabsList, TabsTrigger } from "@/components/ui/tabs";

export default function WorkspaceHeader({
  season, checkedAt, checkedLabel, refreshing, saving, refreshPrices, openCurrentSquad,
}) {
  return (
    <header className="mast">
      <div className="wrap bar">
        <button
          type="button"
          className="brand"
          aria-label="TopTenPercent, open Current squad"
          onClick={openCurrentSquad}
        >
          <svg viewBox="0 0 44 36" fill="currentColor" aria-hidden="true">
            <path d="M9 3H44L39 12H28L16 34H5L17 12H4Z" />
            <path d="M30 16H40L30 34H20Z" />
          </svg>
          TopTenPercent
        </button>
        <TabsList variant="line" aria-label="Workspace">
          <TabsTrigger value="current-squad">Current squad</TabsTrigger>
          <TabsTrigger value="transfers">Transfers</TabsTrigger>
          <TabsTrigger value="values">Player values</TabsTrigger>
          <TabsTrigger value="season">Season</TabsTrigger>
          <TabsTrigger value="history">History</TabsTrigger>
        </TabsList>
        <div className="meta">
          <span>
            <CalendarDays aria-hidden="true" />
            {season}
          </span>
          <small role="status">
            {checkedAt ? (
              <>
                Checked <time dateTime={checkedAt}>{checkedLabel}</time>
              </>
            ) : (
              "Prices not checked"
            )}
          </small>
          <Button
            variant="outline"
            size="sm"
            onClick={refreshPrices}
            disabled={refreshing || saving}
            aria-label={refreshing ? "Refreshing prices and stats" : "Refresh prices & stats"}
          >
            <RefreshCw data-icon="inline-start" />
            {refreshing ? "Refreshing…" : "Refresh"}
          </Button>
        </div>
      </div>
    </header>
  );
}
