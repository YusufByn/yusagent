// yusAgent (YA-10, ticket 48, finitions §23.4, Q-FI2) : une sélection de la trace (Simple ou Details) se
// copie en texte brut seul, calculé par `plainText` (`src/ya/copy-text.ts`) : le code tel qu'il est écrit,
// une ligne par étape et par ligne de diff, rien des boutons. Sans version HTML : une application riche
// (le chat de claude.ai) en faisait un bloc par ligne. Une sélection qui sort de la trace garde la copie
// du navigateur. La commande Copier de VS Code passe par la page (`execCommand("copy")`) : même chemin.
import { plainText } from "../src/ya/copy-text";

document.addEventListener("copy", (event) => {
  const selection = window.getSelection();
  if (!selection || selection.isCollapsed || selection.rangeCount === 0 || !event.clipboardData) return;
  const range = selection.getRangeAt(0);
  const common = range.commonAncestorContainer;
  const element = common instanceof Element ? common : common.parentElement;
  if (!element?.closest(".ya-steps")) return;
  const text = plainText(range.cloneContents(), element.closest("pre") !== null);
  event.clipboardData.setData("text/plain", text);
  event.preventDefault();
});
