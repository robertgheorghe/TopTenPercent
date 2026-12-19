import React, { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import TransferBudget from "./TransferBudget.jsx";
import SquadSetup from "./SquadSetup.jsx";
import "./styles.css";
import "./squad.css";

function App() {
  const [status, setStatus] = useState("Checking connection…");

  useEffect(() => {
    async function checkConnection() {
      try {
        const response = await fetch("/api/health/");
        const data = await response.json();

        if (!response.ok || data.database !== "ok") {
          throw new Error("Database check failed");
        }

        setStatus("PostgreSQL connected.");
      } catch {
        setStatus("Connection failed. Check the Docker logs.");
      }
    }

    checkConnection();
  }, []);

  return (
    <main>
      <header className="app-header">
        <h1>TopTenPercent</h1>
        <p role="status">{status}</p>
      </header>
      <SquadSetup />
      <TransferBudget />
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
