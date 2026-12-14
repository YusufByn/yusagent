// yusAgent (YA-10, ticket 48, §22.8) : les glyphes des fournisseurs, ceux de la planche validée par
// Yusuf le 14/12 (`docs/design/fournisseurs/glyphes.html`), recopiés à l'identique : chaque glyphe
// est un pictogramme original de l'univers d'Uydu, pas un logo ni un dérivé de logo (§22.3, §22.6).
// Grille de 24, contour 1,6, remplissage léger ; une couleur par fournisseur (`GLYPH_COLORS`), ou
// l'encre (`null`) : la couleur du texte du thème. `test/unit/glyphs.test.ts` les compare à la planche.

export type GlyphKey =
  "anthropic" | "openai" | "mistral" | "google" | "deepseek" | "kimi" | "xai" | "copilot" | "router" | "local" | "mcp" | "repli";

const W = 'stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"';
const T = (c: string, o: number) => `fill="${c}" fill-opacity="${o}"`;

/** Le corps SVG (viewBox 0 0 24 24) de chaque glyphe, couleur `c` ; `id` nomme ses masques, unique dans la page. */
export const GLYPHS: Record<GlyphKey, (c: string, id: string) => string> = {
  // Anthropic
  anthropic: (c, id) =>
    `<defs><clipPath id="${id}"><circle cx="12" cy="12" r="9"/></clipPath></defs><circle cx="12" cy="12" r="9" ${T(c, 0.2)} stroke="${c}" ${W}/><g clip-path="url(#${id})" fill="none" stroke="${c}" ${W}><path d="M3 9.5c2.5 0 3.5-2 6-2s3 2 5.5 2"/><path d="M9.5 16.5c2.5 0 3.5-2 6-2s3 2 5.5 2"/></g>`,
  // OpenAI
  openai: (c, id) =>
    `<defs><mask id="${id}"><rect x="-2" y="-2" width="28" height="28" fill="#fff"/><circle cx="16" cy="9" r="7.5" fill="#000"/></mask></defs><circle cx="12" cy="12" r="9" fill="${c}" mask="url(#${id})"/>`,
  // Mistral
  mistral: (c, _id) =>
    `<circle cx="16" cy="8" r="4.2" ${T(c, 0.3)} stroke="${c}" ${W}/><g stroke="${c}" ${W}><path d="M10.9 7.2L5 13.1"/><path d="M12.6 11.4L4.5 19.5"/><path d="M16.8 13.1L10.9 19"/></g>`,
  // Google (Gemini)
  google: (c, _id) =>
    `<circle cx="12" cy="12" r="8" fill="none" stroke="${c}" stroke-width="1.2" stroke-opacity=".55"/><circle cx="6.34" cy="6.34" r="2.8" fill="${c}"/><circle cx="17.66" cy="17.66" r="2.8" fill="${c}"/><circle cx="12" cy="12" r="1" fill="${c}" fill-opacity=".6"/>`,
  // DeepSeek
  deepseek: (c, _id) =>
    `<circle cx="12" cy="12" r="9" ${T(c, 0.12)}/><path d="M13.53 12.47 L13.52 12.62 L13.50 12.78 L13.47 12.93 L13.42 13.08 L13.35 13.24 L13.27 13.38 L13.17 13.53 L13.05 13.66 L12.92 13.79 L12.78 13.91 L12.62 14.01 L12.45 14.10 L12.27 14.18 L12.08 14.24 L11.88 14.29 L11.67 14.31 L11.45 14.32 L11.24 14.30 L11.02 14.27 L10.80 14.21 L10.58 14.14 L10.37 14.04 L10.17 13.92 L9.97 13.78 L9.78 13.63 L9.61 13.45 L9.45 13.25 L9.31 13.04 L9.18 12.81 L9.08 12.57 L8.99 12.31 L8.93 12.04 L8.89 11.77 L8.88 11.49 L8.89 11.20 L8.93 10.92 L9.00 10.63 L9.09 10.35 L9.21 10.07 L9.35 9.80 L9.53 9.55 L9.72 9.30 L9.94 9.08 L10.19 8.87 L10.45 8.68 L10.73 8.51 L11.03 8.37 L11.35 8.25 L11.68 8.16 L12.02 8.10 L12.37 8.07 L12.72 8.08 L13.08 8.11 L13.43 8.18 L13.78 8.28 L14.13 8.41 L14.46 8.58 L14.79 8.77 L15.09 9.00 L15.38 9.25 L15.65 9.54 L15.89 9.85 L16.11 10.18 L16.30 10.54 L16.46 10.91 L16.58 11.30 L16.67 11.70 L16.72 12.12 L16.74 12.54 L16.72 12.97 L16.66 13.39 L16.56 13.81 L16.42 14.23 L16.25 14.64 L16.04 15.03 L15.79 15.40 L15.50 15.76 L15.19 16.09 L14.84 16.39 L14.46 16.67 L14.06 16.91 L13.63 17.11 L13.18 17.28 L12.72 17.41 L12.24 17.50 L11.75 17.55 L11.26 17.55 L10.76 17.51 L10.27 17.42 L9.78 17.29 L9.30 17.11 L8.83 16.89 L8.38 16.63 L7.96 16.32 L7.56 15.98 L7.19 15.60 L6.85 15.19 L6.55 14.74 L6.28 14.27 L6.06 13.77 L5.88 13.24 L5.75 12.70 L5.67 12.15 L5.63 11.59 L5.65 11.02 L5.72 10.46 L5.83 9.89 L6.00 9.34 L6.22 8.80 L6.49 8.27 L6.80 7.77 L7.16 7.30 L7.57 6.85 L8.01 6.45 L8.49 6.08 L9.01 5.75 L9.56 5.47 L10.13 5.23 L10.73 5.05 L11.34 4.92 L11.97 4.84 L12.60 4.82 L13.24 4.86 L13.88 4.95 L14.51 5.10 L15.13 5.31 L15.73 5.57 L16.31 5.89 L16.86 6.26 L17.38 6.67 L17.87 7.14 L18.31 7.65 L18.71 8.20 L19.06 8.79 L19.36 9.41 L19.61 10.06 L19.79 10.73 L19.92 11.42 L19.99 12.12 L19.99 12.83 L19.93 13.54 L19.81 14.25 L19.62 14.94 L19.37 15.63 L19.06 16.29 L18.69 16.92 L18.27 17.52 L17.79 18.09 L17.26 18.61 L16.68 19.09 L16.06 19.51 L15.40 19.88 L14.70 20.20 L13.98 20.45 L13.23 20.63 L12.47 20.76 L11.69 20.81 L10.91 20.79 L10.13 20.71 L9.35 20.55" fill="none" stroke="${c}" ${W}/><circle cx="12" cy="12" r="1.3" fill="${c}"/>`,
  // Kimi (Moonshot)
  kimi: (c, _id) =>
    `<path d="M16.5 2.5a3.5 3.5 0 1 0 3.9 4.6 2.8 2.8 0 0 1-3.9-4.6z" fill="${c}"/><path d="M9 6c2.4 2 3.4 4.8 3.4 7.8V18H5.6v-4.2C5.6 10.8 6.6 8 9 6z" ${T(c, 0.22)} stroke="${c}" ${W}/><circle cx="9" cy="11.5" r="1.4" fill="none" stroke="${c}" ${W}/><path d="M5.6 14.5L3.5 17v2l2.1-1M12.4 14.5l2.1 2.5v2l-2.1-1M9 20v1.5" fill="none" stroke="${c}" ${W}/>`,
  // xAI
  xai: (c, id) =>
    `<defs><clipPath id="${id}a"><rect x="-2" y="-2" width="28" height="13.5"/></clipPath><clipPath id="${id}b"><rect x="-2" y="11.5" width="28" height="14"/></clipPath><mask id="${id}m"><rect x="-2" y="-2" width="28" height="28" fill="#fff"/><circle cx="12" cy="12" r="2.2" fill="#000"/></mask></defs><ellipse cx="12" cy="12" rx="10" ry="3.4" fill="none" stroke="${c}" ${W} clip-path="url(#${id}a)"/><circle cx="12" cy="12" r="5.2" fill="${c}" mask="url(#${id}m)"/><ellipse cx="12" cy="12" rx="10" ry="3.4" fill="none" stroke="${c}" ${W} clip-path="url(#${id}b)"/>`,
  // GitHub Copilot
  copilot: (c, _id) =>
    `<path d="M8.5 3l4.5 9-4.5-2.2L4 12z" ${T(c, 0.18)} stroke="${c}" ${W}/><path d="M15.5 11l4.5 9-4.5-2.2L11 20z" ${T(c, 0.18)} stroke="${c}" ${W}/>`,
  // OpenRouter
  router: (c, _id) =>
    `<rect x="9" y="9" width="6" height="6" rx="1.5" ${T(c, 0.18)} stroke="${c}" ${W}/><g stroke="${c}" ${W}><path d="M5 12h4M15 12h4M12 5v4M12 15v4"/><path d="M3 9.5v5M21 9.5v5M9.5 3h5M9.5 21h5"/></g>`,
  // Serveurs locaux
  local: (c, _id) =>
    `<path d="M2.5 20.5a9.5 6.5 0 0 1 19 0z" ${T(c, 0.18)} stroke="${c}" ${W}/><path d="M11 14.5V3.5" stroke="${c}" ${W}/><path d="M11 3.5h7l-1.8 2.5L18 8.5h-7" ${T(c, 0.18)} stroke="${c}" ${W}/>`,
  // Repli (fournisseur sans glyphe)
  repli: (c, _id) =>
    `<path d="M12 3.7L14.29 9.74L20.75 10.06L15.71 14.11L17.41 20.34L12 16.8L6.59 20.34L8.29 14.11L3.25 10.06L9.71 9.74z" ${T(c, 0.18)} stroke="${c}" ${W}/>`,
  // Serveurs MCP
  mcp: (c, _id) =>
    `<path d="M5 18L9.5 7.5 16.5 11 19.5 4" fill="none" stroke="${c}" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round"/><g ${T(c, 0.3)} stroke="${c}" ${W}><circle cx="5" cy="18" r="1.9"/><circle cx="9.5" cy="7.5" r="1.9"/><circle cx="16.5" cy="11" r="1.9"/></g><circle cx="19.5" cy="4" r="1.3" fill="${c}"/>`,
};

/**
 * La couleur de chaque glyphe : celle de la planche en sombre ; en clair, la même mêlée de 25 % d'encre
 * (#0E0E10, valeurs figées : l'encre du thème ferait tomber Mistral sous 3:1 en Light Modern), de 3,33 à
 * 5,03:1 sur blanc (Q-L5). `null` : l'encre.
 */
export const GLYPH_COLORS: Record<GlyphKey, { dark: string; light: string } | null> = {
  anthropic: { dark: "#E0896B", light: "#AC6A54" },
  openai: null,
  mistral: { dark: "#F2A93B", light: "#B98230" },
  google: { dark: "#7AA7F5", light: "#5F81BC" },
  deepseek: { dark: "#6F86FF", light: "#5768C3" },
  kimi: { dark: "#4FBDE3", light: "#3F91AE" },
  xai: null,
  copilot: null,
  router: null,
  local: null,
  mcp: null,
  repli: null,
};

/** Les identifiants des fournisseurs (`crates/pa-cli/src/provider_login.rs`) et leur glyphe ; les autres ont l'étoile de repli. */
const BY_PROVIDER: Record<string, GlyphKey> = {
  anthropic: "anthropic",
  openai: "openai",
  "openai-codex": "openai",
  mistral: "mistral",
  google: "google",
  "google-vertex": "google",
  deepseek: "deepseek",
  moonshotai: "kimi",
  "moonshotai-cn": "kimi",
  "kimi-coding": "kimi",
  xai: "xai",
  "github-copilot": "copilot",
  openrouter: "router",
};

/** Le glyphe d'un fournisseur ; un serveur local a la planète au drapeau, quel que soit son nom. */
export function glyphFor(provider: string, local = false): GlyphKey {
  if (local) return "local";
  return Object.hasOwn(BY_PROVIDER, provider) ? BY_PROVIDER[provider] : "repli";
}
