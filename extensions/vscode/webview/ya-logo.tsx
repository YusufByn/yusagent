// yusAgent (YA-10, ticket 48, PR logo) : le logo validé par Yusuf le 12/12 (« Satellite mignon, C · Système »,
// docs/design/logo/). Ses formes sont celles de logo.svg et de logo-small.svg, recopiées sans le manifeste
// C2PA dans ya-logo.json (test/unit/logo.test.ts y veille). Couleurs fixes, identiques en sombre et en clair.
import { createElement, useId, type ReactElement } from "react";
import json from "./ya-logo.json";

type Shape = { tag: string; attrs: Record<string, string> };
const data = json as unknown as { full: Shape[]; small: Shape[] };

/** `stroke-opacity` → `strokeOpacity` : les noms d'attributs SVG tels que React les attend. */
const camel = (name: string) => name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

/**
 * Le logo, fixe, à `size` px de la maquette (rapportés à la police de VS Code par `--ya-u`) : complet à
 * 20 px et plus, simple (sans lune verte ni étoiles) en dessous (docs/design/logo/README.md).
 */
export function Logo({ size }: { size: number }) {
  // Un dégradé par logo : les deux fichiers nomment le leur `ya-logo-orb`.
  const prefix = useId().replace(/[^\w-]/g, "");
  const shapes: Shape[] = size >= 20 ? data.full : data.small;
  const local = (value: string) => value.replace(/url\(#([^)]+)\)/g, (_, id: string) => `url(#${prefix}-${id})`);
  const props = (shape: Shape, key: number) =>
    Object.fromEntries([
      ["key", key],
      ...Object.entries(shape.attrs).map(([name, value]) => [camel(name), name === "id" ? `${prefix}-${value}` : local(value)]),
    ]);
  const defs: ReactElement[] = [];
  const drawn: ReactElement[] = [];
  shapes.forEach((shape, index) => {
    if (shape.tag === "stop") return;
    if (shape.tag === "radialGradient") {
      const stops: ReactElement[] = [];
      for (let next = index + 1; shapes[next]?.tag === "stop"; next++) stops.push(createElement("stop", props(shapes[next], next)));
      defs.push(createElement(shape.tag, props(shape, index), stops));
      return;
    }
    drawn.push(createElement(shape.tag, props(shape, index)));
  });
  const side = `calc(var(--ya-u) * ${size})`;
  return (
    <svg className="ya-logo" viewBox="0 0 100 100" style={{ width: side, height: side }} aria-hidden="true" focusable="false">
      <defs>{defs}</defs>
      {drawn}
    </svg>
  );
}
