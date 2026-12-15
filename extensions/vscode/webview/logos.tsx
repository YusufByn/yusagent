// yusAgent (YA-10, ticket 48, §22.8) : les glyphes des fournisseurs, à la place des initiales du
// bouchon du ticket 24 (PR I). Mêmes exports que le fichier d'Unharnessed (157dcdc1d), dessin de
// yusAgent : la planche `docs/design/fournisseurs/glyphes.html` (`src/ya/glyphs.ts`), en
// `currentColor`. La couleur du fournisseur passe par deux propriétés, sombre et clair
// (`ya-models.css`) ; sans couleur, le glyphe prend l'encre, la couleur du texte autour.
import { useState, type CSSProperties } from "react";

import { GLYPH_COLORS, GLYPHS, glyphFor, type GlyphKey } from "../src/ya/glyphs";

let drawn = 0;

/** Un glyphe ; ses masques ont un identifiant propre à l'instance (plusieurs glyphes par page). */
function Glyph({ glyph }: { glyph: GlyphKey }) {
  const [id] = useState(() => `ya-glyph-${++drawn}`);
  const colors = GLYPH_COLORS[glyph];
  const style = colors
    ? ({
        "--ya-glyph": colors.dark,
        "--ya-glyph-light": colors.light,
      } as CSSProperties)
    : undefined;
  return (
    <span className={`logo ya-glyph is-${glyph}${colors ? " has-color" : ""}`} style={style} aria-hidden="true">
      <svg viewBox="0 0 24 24" dangerouslySetInnerHTML={{ __html: GLYPHS[glyph]("currentColor", id) }} />
    </span>
  );
}

export function ProviderLogo({ provider, local }: { provider: string; name: string; local?: boolean }) {
  return <Glyph glyph={glyphFor(provider, local)} />;
}

export function ProviderAvatar({
  provider,
  name,
  className,
  local,
}: {
  provider: string;
  name: string;
  className: string;
  local?: boolean;
}) {
  return (
    <span className={className}>
      <ProviderLogo provider={provider} name={name} local={local} />
    </span>
  );
}

/** Un service ou un serveur MCP : la constellation. */
export function ServiceAvatar({ className }: { service: string; name: string; className: string }) {
  return (
    <span className={className}>
      <Glyph glyph="mcp" />
    </span>
  );
}

export function McpLogo() {
  return <Glyph glyph="mcp" />;
}
