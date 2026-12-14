// yusAgent (YA-10, ticket 48, §22.8) : glyphes des fournisseurs. Bouchon du test rouge.

export type GlyphKey =
  | "anthropic"
  | "openai"
  | "mistral"
  | "google"
  | "deepseek"
  | "kimi"
  | "xai"
  | "copilot"
  | "router"
  | "local"
  | "mcp"
  | "repli";

export const GLYPHS: Partial<Record<GlyphKey, (color: string, id: string) => string>> = {};

export const GLYPH_COLORS: Partial<Record<GlyphKey, { dark: string; light: string } | null>> = {};

export function glyphFor(_provider: string, _local = false): GlyphKey {
  return "repli";
}
