// yusAgent (YA-10, ticket 48, finitions §23.4) : le texte brut d'une sélection de la trace.
// Bouchon du commit rouge : le code arrive au commit suivant.

/** Ce que la copie lit d'un nœud du DOM (un fragment cloné de la sélection). */
export interface CopyNode {
  nodeType: number;
  nodeName: string;
  textContent: string | null;
  childNodes: ArrayLike<CopyNode>;
  getAttribute?(name: string): string | null;
}

/** Le texte brut de `root` ; `pre` : la sélection est tout entière dans un `pre`. */
export function plainText(_root: CopyNode, _pre = false): string {
  return "";
}
