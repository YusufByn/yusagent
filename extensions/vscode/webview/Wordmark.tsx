// yusAgent (YA-10, ticket 24, PR I ; ticket 48, PR logo) : le nom, en texte (Geist 600, `ya-screen.css`).
// Le logo est dans ya-logo.tsx ; le `LogoGlyph` d'Unharnessed (157dcdc1d, vscode/webview/) est retiré.

export function Wordmark(_: { animated?: boolean }) {
  return <span className="wordmark">yusAgent</span>;
}
