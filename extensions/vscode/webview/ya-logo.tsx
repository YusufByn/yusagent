// yusAgent (YA-10, ticket 48, PR logo) : le logo validé par Yusuf le 12/12 (« Satellite mignon, C · Système »,
// docs/design/logo/). Ses formes sont celles de logo.svg et de logo-small.svg, recopiées sans le manifeste
// C2PA dans ya-logo.json (test/unit/logo.test.ts y veille). Couleurs fixes, identiques en sombre et en clair.
// Animé selon l'état (48-design.md §18) : les animations de docs/design/logo/animations.html, dans ya-logo.css.
import { createElement, Fragment, useId, type ReactElement } from "react";
import "./ya-logo.css";
import json from "./ya-logo.json";

type Shape = { tag: string; attrs: Record<string, string> };
const data = json as unknown as { full: Shape[]; small: Shape[] };

/**
 * L'état d'un logo animé : `work` et `think` en boucle, `wink`, `oops` et `hello` une fois, `idle` en
 * attente (conversation vide), `stopped` yeux fermés, `still` immobile. Sans état : fixe (l'en-tête).
 */
export type LogoState = "work" | "think" | "wink" | "oops" | "stopped" | "still" | "hello" | "idle";

/** La durée des animations jouées une fois (`ya-logo.css`), après laquelle le logo passe à l'état suivant. */
export const LOGO_ONCE_MS = { wink: 900, oops: 1600, hello: 1300 } as const;

/** `stroke-opacity` → `strokeOpacity` : les noms d'attributs SVG tels que React les attend. */
const camel = (name: string) => name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase());

/** Une classe pour les formes qui bougent seules : les yeux, les joues, la lune verte (d'après leur couleur). */
function part(shape: Shape, eyes: number): string | undefined {
  if (shape.attrs.fill === "#0B0C0E") return `ya-logo-eye ya-logo-eye-${eyes === 0 ? "l" : "r"}`;
  if (shape.attrs.fill === "#FF9EB0") return "ya-logo-cheek";
  if (shape.attrs.fill === "#86D3A3") return "ya-logo-moon-g";
  return undefined;
}

/**
 * La lune bleue sur l'anneau (ellipse de 44 × 15, inclinée de -18° autour de (50, 56)) : dans le repère
 * où l'anneau est un cercle, elle est en (37,256 ; -23,093), à 43,8 du centre. Elle y tourne (`ya-logo-moon-b`),
 * redressée à chaque instant (`ya-logo-moon-back`), et suit donc l'anneau au lieu d'un cercle.
 */
const RING = "rotate(-18 50 56) translate(50 56) scale(1 0.340909)";
const ON_RING = "translate(37.256 -23.093)";
const UPRIGHT = "scale(1 2.933333) rotate(18) translate(-83 -37)";

/** La goutte de sueur d'Oups, telle que dans le prototype (`animations.html`). */
const DROP = "M70 40 C70 40 66 46 66 48.5 A4 4 0 0 0 74 48.5 C74 46 70 40 70 40Z";

/**
 * Le logo à `size` px de la maquette (rapportés à la police de VS Code par `--ya-u`) : complet à 20 px
 * et plus, simple (sans lune verte ni étoiles) en dessous (docs/design/logo/README.md). Les formes sont
 * regroupées comme dans le prototype : le corps (avec la lune bleue, qui tourne sur l'anneau), les étoiles.
 */
export function Logo({ size, state }: { size: number; state?: LogoState }) {
  // Un dégradé par logo : les deux fichiers nomment le leur `ya-logo-orb`.
  const prefix = useId().replace(/[^\w-]/g, "");
  const shapes: Shape[] = size >= 20 ? data.full : data.small;
  const local = (value: string) => value.replace(/url\(#([^)]+)\)/g, (_, id: string) => `url(#${prefix}-${id})`);
  const props = (shape: Shape, key: number, className?: string) =>
    Object.fromEntries([
      ["key", key],
      ...(className ? [["className", className]] : []),
      ...Object.entries(shape.attrs).map(([name, value]) => [camel(name), name === "id" ? `${prefix}-${value}` : local(value)]),
    ]);
  const defs: ReactElement[] = [];
  const body: ReactElement[] = [];
  const isMoon = (shape: Shape) => shape.tag === "circle" && shape.attrs.fill === "#9DB8FF";
  const moonAt = shapes.findIndex(isMoon);
  const stars: ReactElement[] = [];
  const orbit = (
    <g transform={RING}>
      <g className="ya-logo-moon-b">
        <g transform={ON_RING}>
          <g className="ya-logo-moon-back">
            <g transform={UPRIGHT}>{createElement(shapes[moonAt].tag, props(shapes[moonAt], moonAt))}</g>
          </g>
        </g>
      </g>
    </g>
  );
  let eyes = 0;
  shapes.forEach((shape, index) => {
    if (shape.tag === "stop") return;
    if (shape.tag === "radialGradient") {
      const stops: ReactElement[] = [];
      for (let next = index + 1; shapes[next]?.tag === "stop"; next++) stops.push(createElement("stop", props(shapes[next], next)));
      defs.push(createElement(shape.tag, props(shape, index), stops));
      return;
    }
    if (shape.tag === "path") {
      // Chaque étoile dans son groupe : l'animation y pose sa transformation sans écraser celle de la forme.
      stars.push(
        <g key={index} className="ya-logo-star">
          {createElement(shape.tag, props(shape, index))}
        </g>,
      );
      return;
    }
    if (isMoon(shape)) return;
    const className = part(shape, eyes);
    if (className?.startsWith("ya-logo-eye")) eyes++;
    body.push(createElement(shape.tag, props(shape, index, className)));
    // La lune bleue juste après l'anneau, derrière l'orbe comme lui : elle passe derrière en tournant.
    if (shape.tag === "ellipse" && shape.attrs.stroke) body.push(<Fragment key="moon">{orbit}</Fragment>);
  });
  if (state === "oops") body.push(<path key="drop" className="ya-logo-drop" d={DROP} fill="#9DB8FF" />);
  const side = `calc(var(--ya-u) * ${size})`;
  return (
    <svg className={state ? `ya-logo is-${state}` : "ya-logo"} viewBox="0 0 100 100" style={{ width: side, height: side }} aria-hidden="true" focusable="false">
      <defs>{defs}</defs>
      <g className="ya-logo-body">{body}</g>
      {stars.length > 0 && <g className="ya-logo-stars">{stars}</g>}
    </svg>
  );
}
