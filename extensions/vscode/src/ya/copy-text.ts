// yusAgent (YA-10, ticket 48, finitions §23.4) : le texte brut d'une sélection de la trace.
// Chromium tire le texte copié de la mise en page : chaque enfant d'un conteneur `flex` y devient un bloc,
// d'où une ligne par élément (icône, titre, durée, liens). La version HTML de la copie, que lisent les
// applications riches (le chat de claude.ai), y faisait un bloc par ligne du code. La copie de la trace
// n'écrit donc que ce texte, calculé sur le DOM : le texte des `pre` tel quel, une ligne par bloc, rien
// des boutons ni de ce qui est masqué aux lecteurs d'écran.

/** Ce que la copie lit d'un nœud du DOM (un fragment cloné de la sélection). */
export interface CopyNode {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  childNodes: ArrayLike<CopyNode>;
  getAttribute?(name: string): string | null;
}

const TEXT = 3;
const ELEMENT = 1;
const FRAGMENT = 11;

/** Les éléments qui passent à la ligne, quelle que soit leur mise en page. */
const BLOCKS = new Set([
  "ARTICLE",
  "ASIDE",
  "BLOCKQUOTE",
  "DD",
  "DIV",
  "DL",
  "DT",
  "FIGURE",
  "FOOTER",
  "H1",
  "H2",
  "H3",
  "H4",
  "H5",
  "H6",
  "HEADER",
  "HR",
  "LI",
  "OL",
  "P",
  "PRE",
  "SECTION",
  "TABLE",
  "TR",
  "UL",
]);

/** Ce qui ne se copie pas : les commandes et les dessins. */
const SKIPPED = new Set(["BUTTON", "SVG", "IMG", "INPUT", "TEXTAREA", "SELECT", "SCRIPT", "STYLE"]);

/**
 * Le texte brut de `root` ; `pre` : la sélection est tout entière dans un `pre`. Un élément qui porte
 * `data-copy` se copie comme ce texte (le moins U+2212 du diff, copié en « - »).
 */
export function plainText(root: CopyNode, pre = false): string {
  let out = "";
  /** Un bloc s'est ouvert ou fermé depuis le dernier texte : le prochain texte part sur une ligne neuve. */
  let pendingBreak = false;
  /** Le dernier texte écrit vient d'un `pre` : ses espaces en fin de ligne comptent. */
  let lastPre = false;

  const write = (text: string, inPre: boolean) => {
    const atLineStart = out === "" || out.endsWith("\n") || pendingBreak;
    const shown = inPre ? text : atLineStart ? text.replace(/^\s+/, "") : text;
    if (shown === "") return;
    if (pendingBreak && out !== "" && !out.endsWith("\n")) {
      if (!lastPre) out = out.replace(/[ \t]+$/, "");
      out += "\n";
    }
    pendingBreak = false;
    out += shown;
    lastPre = inPre;
  };

  const walk = (node: CopyNode, inPre: boolean) => {
    if (node.nodeType === TEXT) {
      const data = node.textContent ?? "";
      write(inPre ? data : data.replace(/\s+/g, " "), inPre);
      return;
    }
    if (node.nodeType !== ELEMENT && node.nodeType !== FRAGMENT) return;
    const name = node.nodeName.toUpperCase();
    if (node.nodeType === ELEMENT) {
      if (SKIPPED.has(name) || node.getAttribute?.("aria-hidden") === "true") return;
      const copy = node.getAttribute?.("data-copy");
      if (copy !== null && copy !== undefined) {
        write(copy, true);
        return;
      }
      if (name === "BR") {
        write("\n", true);
        return;
      }
    }
    const block = node.nodeType === ELEMENT && BLOCKS.has(name);
    if (block) pendingBreak = true;
    for (const child of Array.from(node.childNodes)) walk(child, inPre || name === "PRE");
    if (block) pendingBreak = true;
  };

  walk(root, pre);
  return lastPre ? out : out.replace(/[ \t]+$/, "");
}
