import { createRoot } from "react-dom/client";
import SquadSetup from "./SquadSetup.jsx";
import "./styles.css";
import "./squad.css";

function App() {
  return (
    <main>
      <header className="app-header">
        <h1>TopTenPercent</h1>
      </header>
      <SquadSetup />
    </main>
  );
}

createRoot(document.getElementById("root")).render(<App />);
