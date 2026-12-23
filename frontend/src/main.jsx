import { createRoot } from "react-dom/client";
import "@fontsource-variable/dm-sans";
import "./theme.css";
import "./styles.css";
import "./squad.css";
import SquadSetup from "./SquadSetup.jsx";

createRoot(document.getElementById("root")).render(<SquadSetup />);
