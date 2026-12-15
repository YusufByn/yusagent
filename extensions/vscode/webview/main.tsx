import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./powder";
import "./ya-probe"; // yusAgent : sonde des tests e2e
import "./ya-copy"; // yusAgent (ticket 48, finitions §23.4) : la trace se copie en texte brut
import "./ya-tokens.css"; // yusAgent (ticket 48, PR A) : jetons du thème, couleurs d'état, polices ; avant les autres feuilles
import "./styles.css";
import "./ya-settings.css"; // yusAgent (ticket 31) : les écrans Settings, règles d'Unharnessed
import "./ya-providers.css"; // yusAgent (ticket 40) : écrans Providers et SignIn, règles d'Unharnessed
import "./ya-restore.css"; // yusAgent (ticket 43, PR 3b) : « revenir à ce message »
import "./ya-kernel.css"; // yusAgent (ticket 43, PR 4) : panneau du kernel, règles d'Unharnessed
import "./ya-screen.css"; // yusAgent (ticket 48, PR B) : l'écran des maquettes, après les autres feuilles
import "./ya-models.css"; // yusAgent (ticket 48, §22.8-22.9) : glyphes des fournisseurs, sélecteur à favoris
import { post } from "./vscode";

// A crash empties the panel: what threw goes to the log.
createRoot(document.getElementById("root")!, {
  onUncaughtError: (error, info) => {
    const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
    post({ type: "crashed", error: `${text}${info.componentStack ?? ""}` });
  },
}).render(<App />);
