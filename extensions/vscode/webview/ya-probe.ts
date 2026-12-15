// yusAgent (YA-10, ticket 24, tests e2e) : sur `probe`, la webview renvoie son texte visible et ses
// sélecteurs à l'hôte (`src/view.ts`). Rien ne sort de VS Code.
// PR 3 : `probeInput` agit comme un utilisateur (texte tapé dans la zone de message, focus, touches,
// clic sur un bouton de la boîte de permission), puis renvoie la même sonde.
// Ticket 31 : l'état de la boîte (touches et boutons prêts, touches reçues) et des actions jouées à
// l'ouverture de la prochaine boîte, pour vérifier ses délais sans l'horloge du test.
import type { Look, LookRect, Probe, ProbeInput, ProbeLook } from "../src/protocol";
import { buttonsReady, BUTTONS_DELAY_MS } from "../src/ya/permission-keys";
import { currentBox, onNextBoxOpen } from "./ya-box-state";
import { onHostMessage, post } from "./vscode";

const BOX = ".ya-permission";
const COMPOSER = "textarea.composer-input";

let clicked: Probe["clicked"];
/** Ticket 48 (finitions §23.4) : la dernière copie, lue après les gestionnaires de la page (fenêtre, phase de remontée). */
let copied: Probe["copied"] = null;
let executed: boolean | undefined;
window.addEventListener("copy", (event) => {
  const data = event.clipboardData;
  copied = { prevented: event.defaultPrevented, types: data ? Array.from(data.types) : [], text: data?.getData("text/plain") ?? "" };
});
/** Ticket 31 : le dernier clic de la sonde sur un bouton de la boîte, avec son état à cet instant. */
let boxClick: { name: string; disabled: boolean } | undefined;

/** Ticket 31 : la boîte ouverte, lue avec les fonctions de `src/ya/permission-keys.ts`. */
function boxProbe(): Probe["box"] {
  const box = currentBox();
  if (!box) return null;
  const now = Date.now();
  return {
    keysReady: box.keys.armed(now),
    buttonsReady: buttonsReady(box.openedAt, now),
    keysReadyAt: box.keys.readyAt(),
    buttonsReadyAt: box.openedAt + BUTTONS_DELAY_MS,
    keys: [...box.log],
    ...(boxClick && { click: boxClick }),
  };
}

/** Un clic sur un bouton de la boîte par son nom ; `click()` sur un bouton désactivé ne fait rien, comme un vrai clic. */
function clickBox(name: string): void {
  const button = Array.from(document.querySelectorAll<HTMLButtonElement>(`${BOX} .ya-permission-actions button`)).find(
    (candidate) => candidate.textContent === name,
  );
  if (!button) return;
  boxClick = { name, disabled: button.disabled };
  button.click();
}

/** Des touches envoyées à l'élément qui a le focus. */
function press(keys: string[]): void {
  const target = (document.activeElement as HTMLElement | null) ?? document.body;
  for (const key of keys) target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
}

/** Ticket 48 (finitions) : les règles dont le texte contient tous les morceaux, `@media` compris. */
function rulesWith(parts: string[]): string[] {
  const found: string[] = [];
  const walk = (rules: CSSRuleList, context: string) => {
    for (const rule of Array.from(rules)) {
      if (rule instanceof CSSMediaRule) walk(rule.cssRules, `@media ${rule.conditionText} `);
      else if (parts.every((part) => `${context}${rule.cssText}`.includes(part))) found.push(`${context}${rule.cssText}`);
    }
  };
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      walk(sheet.cssRules, "");
    } catch {
      // Une feuille d'une autre origine ne se lit pas : il n'y en a pas dans la page.
    }
  }
  return found;
}

function probe(look?: ProbeLook[], rules?: string[]): Probe {
  const active = document.activeElement;
  return {
    active: active && active !== document.body ? (active.getAttribute("aria-label") ?? active.textContent?.trim() ?? null) : null,
    copied,
    executed,
    ...(rules && { rules: rulesWith(rules) }),
    viewport: { width: document.documentElement.clientWidth, height: document.documentElement.clientHeight },
    theme: document.body.className,
    fonts: Array.from(document.fonts).map((face) => ({ family: face.family.replace(/^["']|["']$/g, ""), weight: face.weight, status: face.status })),
    ...(look && { looks: look.map(lookAt) }),
    clicked,
    visibleInert: Array.from(document.querySelectorAll<HTMLElement>("[inert]")).filter((element) => {
      const rect = element.getBoundingClientRect();
      return rect.width > 0 && rect.height > 0;
    }).length,
    text: document.body.innerText,
    toggles: Array.from(document.querySelectorAll<HTMLElement>("button[aria-expanded]")).map((button) => {
      const rect = button.getBoundingClientRect();
      return {
        text: button.textContent?.trim() ?? "",
        expanded: button.getAttribute("aria-expanded") === "true",
        inert: button.closest("[inert]") !== null,
        visible: rect.width > 0 && rect.height > 0,
      };
    }),
    selects: Array.from(document.querySelectorAll("select")).map((select) => ({
      label: select.getAttribute("aria-label"),
      value: select.value,
      disabled: select.disabled,
      options: Array.from(select.options).map((option) => option.text),
    })),
    input: document.querySelector(COMPOSER)?.getAttribute("aria-label") ?? null,
    focused: active?.matches(BOX) ? "box" : active?.matches(COMPOSER) ? "composer" : "other",
    box: boxProbe(),
    switches: Array.from(document.querySelectorAll<HTMLElement>('[role="switch"]')).map((element) => {
      const rect = element.getBoundingClientRect();
      const knob = element.querySelector<HTMLElement>(".switch-knob")?.getBoundingClientRect();
      return {
        label: element.getAttribute("aria-label"),
        width: rect.width,
        height: rect.height,
        checked: element.getAttribute("aria-checked") === "true",
        background: getComputedStyle(element).backgroundColor,
        knobLeft: knob ? knob.left - rect.left : null,
      };
    }),
    spinners: Array.from(document.querySelectorAll<HTMLElement>(".spinner")).map((element) => {
      const rect = element.getBoundingClientRect();
      return { width: rect.width, height: rect.height };
    }),
    boxButtons: Array.from(document.querySelectorAll<HTMLButtonElement>(`${BOX} .ya-permission-actions button`)).map((button) => ({
      name: button.textContent ?? "",
      disabled: button.disabled,
    })),
    kernel: kernelProbe(),
  };
}

function rectOf(element: Element): LookRect {
  const { left, top, right, bottom, width, height } = element.getBoundingClientRect();
  return { left, top, right, bottom, width, height };
}

/** Ticket 48 : une couleur (valeur d'une variable CSS lue sur `element`) résolue en `rgb(…)` par le navigateur. */
function resolvedColor(element: Element, variable: string): string {
  const sample = document.createElement("span");
  sample.style.color = `var(${variable})`;
  sample.style.display = "none";
  element.appendChild(sample);
  const color = getComputedStyle(sample).color;
  sample.remove();
  return getComputedStyle(element).getPropertyValue(variable).trim() === "" ? "" : color;
}

/** Ticket 48 : les éléments d'une demande `ProbeLook` (voir `Look`). */
function lookAt({ selector, text, style = [], colors = [], pseudo, attrs = [] }: ProbeLook): Look {
  const found = Array.from(document.querySelectorAll(selector)).filter((element) => text === undefined || (element.textContent ?? "").includes(text));
  return {
    selector,
    items: found.map((element) => {
      const computed = getComputedStyle(element, pseudo);
      return {
        text: (element as HTMLElement).innerText ?? element.textContent ?? "",
        content: (element.textContent ?? "").replace(/\s+/g, " ").trim(),
        clipped: element.scrollWidth > element.clientWidth + 1,
        scroll: { top: element.scrollTop, height: element.scrollHeight, client: element.clientHeight },
        rect: rectOf(element),
        visible: onScreen(element),
        children: Array.from(element.children)
          .map((child) => ({ ...rectOf(child), text: child.textContent ?? "" }))
          .filter((child) => child.width > 0 && child.height > 0),
        style: Object.fromEntries(style.map((name) => [name, computed.getPropertyValue(name)])),
        colors: Object.fromEntries(colors.map((name) => [name, resolvedColor(element, name)])),
        attrs: Object.fromEntries(attrs.map((name) => [name, element.getAttribute(name)])),
      };
    }),
  };
}

/** Ticket 43 (PR 4) : une partie de l'élément à l'écran, hors des parents repliés ou rognés. */
function onScreen(element: Element): boolean {
  const rect = element.getBoundingClientRect();
  let [top, bottom, left, right] = [rect.top, rect.bottom, rect.left, rect.right];
  for (let parent = element.parentElement; parent; parent = parent.parentElement) {
    const style = getComputedStyle(parent);
    if (style.overflowX === "visible" && style.overflowY === "visible") continue;
    const box = parent.getBoundingClientRect();
    [top, bottom, left, right] = [Math.max(top, box.top), Math.min(bottom, box.bottom), Math.max(left, box.left), Math.min(right, box.right)];
  }
  return bottom - top >= 1 && right - left >= 1;
}

/** Ticket 43 (PR 4) : le panneau du kernel (voir `Probe.kernel`). */
function kernelProbe(): Probe["kernel"] {
  return {
    titles: Array.from(document.querySelectorAll(".kernel-title")).map((title) => ({
      text: title.textContent ?? "",
      visible: onScreen(title),
    })),
    stacks: Array.from(document.querySelectorAll(".kernel-stack")).map((stack) => ({ height: stack.getBoundingClientRect().height })),
    previews: Array.from(document.querySelectorAll<HTMLElement>(".kernel-preview")).map((preview) => {
      const lines = Array.from(preview.children);
      const last = lines.at(-1);
      const scrolled = preview.scrollTop;
      preview.scrollTop = preview.scrollHeight;
      const lastVisible = last !== undefined && onScreen(last);
      preview.scrollTop = scrolled;
      return {
        name: preview.closest(".kernel-row-inner")?.querySelector(".kernel-vname")?.textContent ?? "",
        open: preview.closest(".kernel-row-inner")?.classList.contains("is-open") ?? false,
        text: lines.map((line) => line.textContent ?? "").join("\n"),
        visible: onScreen(preview),
        height: preview.getBoundingClientRect().height,
        scrolls: preview.scrollHeight > preview.clientHeight + 1,
        last: last?.textContent ?? "",
        lastVisible,
      };
    }),
    end: transcriptEnd(),
  };
}

/** Contrôle de Yusuf (défaut 6) : la fin de la conversation et le fondu du panneau (voir `Probe.kernel.end`). */
function transcriptEnd(): Probe["kernel"]["end"] {
  const transcript = document.querySelector<HTMLElement>(".transcript");
  const last = transcript?.lastElementChild;
  if (!transcript || !last) return null;
  const dock = document.querySelector<HTMLElement>(".dock");
  const shown = dock?.querySelector(":scope > .kernel-collapse.is-shown") ? dock : null;
  return {
    scrolls: transcript.scrollHeight > transcript.clientHeight + 1,
    atEnd: transcript.scrollHeight - transcript.scrollTop - transcript.clientHeight < 1,
    lastBottom: last.getBoundingClientRect().bottom,
    fadeTop: shown ? shown.getBoundingClientRect().top - parseFloat(getComputedStyle(shown, "::before").height) : null,
  };
}

/** Ticket 43 (PR 4) : l'élément du panneau du kernel que vise `ProbeInput.kernelClick`. */
function kernelTarget(target: NonNullable<ProbeInput["kernelClick"]>): HTMLElement | undefined {
  if ("pill" in target) {
    return Array.from(document.querySelectorAll<HTMLElement>(".kernel-pill")).find((pill) =>
      (pill.getAttribute("aria-label") ?? "").includes(target.pill === "variables" ? "variable" : "server"),
    );
  }
  return Array.from(document.querySelectorAll<HTMLElement>(".kernel-row.is-var")).find(
    (row) => row.querySelector(".kernel-vname")?.textContent === target.variable,
  );
}

/** Un clic comme celui d'un utilisateur (voir `ProbeInput.userClick`). */
function userClick(text: string, within?: string): Probe["clicked"] {
  // Texte exact d'abord, sinon contenu ; le dernier de la page (le plus récent de la conversation).
  // Ticket 28 : un bouton sans texte (icône) par son nom, `aria-label` exact.
  const buttons = Array.from(document.querySelectorAll<HTMLElement>(within === undefined ? "button" : `${within} button`));
  const exact = buttons.filter(
    (candidate) => candidate.textContent?.trim() === text || (!candidate.textContent?.trim() && candidate.getAttribute("aria-label") === text),
  );
  const button = (exact.length > 0 ? exact : buttons.filter((candidate) => candidate.textContent?.includes(text))).at(-1);
  return clickElement(button);
}

/** Le clic d'utilisateur sur `button` : amené à l'écran, élément réellement sous le pointeur. */
function clickElement(button: HTMLElement | undefined): Probe["clicked"] {
  if (!button) return "missing";
  button.scrollIntoView({ block: "center" });
  const rect = button.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return "covered";
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  const hit = document.elementFromPoint(x, y);
  if (!hit) return "covered";
  if (hit.closest("[inert]")) return "inert";
  if (!(hit === button || button.contains(hit))) return "covered";
  const init = { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 };
  hit.dispatchEvent(new PointerEvent("pointerdown", init));
  hit.dispatchEvent(new MouseEvent("mousedown", init));
  hit.dispatchEvent(new PointerEvent("pointerup", init));
  hit.dispatchEvent(new MouseEvent("mouseup", init));
  hit.dispatchEvent(new MouseEvent("click", init));
  return "clicked";
}

function act({ type, focus, keys, click, userClick: clickText, within, atBoxOpen, kernelClick, toEnd, toTop, loadFonts, width, focusOn, select, copy }: ProbeInput): void {
  // Ticket 48 (finitions §23.1) : comme la touche Tab jusqu'à cet élément.
  if (focusOn !== undefined) Array.from(document.querySelectorAll<HTMLElement>(focusOn)).at(-1)?.focus();
  // Ticket 48 (finitions §23.4) : une sélection à la souris ; la zone de message garderait sinon la copie pour elle.
  if (select) {
    copied = null;
    (document.activeElement as HTMLElement | null)?.blur();
    const first = document.querySelector(select.from);
    const last = Array.from(document.querySelectorAll(select.to ?? select.from)).at(-1);
    const selection = window.getSelection();
    if (first && last && selection) {
      const range = document.createRange();
      range.setStartBefore(first);
      range.setEndAfter(last);
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }
  // Ticket 48 (finitions §23.4) : une copie, l'événement `copy` de la page avec son presse-papiers (`DataTransfer`).
  // `execCommand("copy")` est refusé sans geste de l'utilisateur (run 49519740502) : le vrai presse-papiers ne
  // se remplit pas depuis la sonde. Ce que la page écrit dans l'événement est ce que le navigateur y copierait.
  if (copy) {
    const selection = window.getSelection();
    const start = selection && selection.rangeCount > 0 ? selection.getRangeAt(0).startContainer : null;
    const target = start instanceof Element ? start : (start?.parentElement ?? document.body);
    const event = new ClipboardEvent("copy", { clipboardData: new DataTransfer(), bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    // Sans gestionnaire de la page, le navigateur copierait le texte de la sélection : celui de `toString()`.
    if (!event.defaultPrevented && copied) copied.text = selection?.toString() ?? "";
    executed = true;
  }
  // Ticket 48 (PR B, contrôle de Yusuf) : un panneau étroit, sans redimensionner la vue.
  if (width !== undefined) document.body.style.maxWidth = width === null ? "" : `${width}px`;
  // Ticket 48 : comme un texte qui utilise ces polices ; leur état se lit ensuite dans `Probe.fonts`.
  for (const family of loadFonts ?? []) void document.fonts.load(`16px "${family}"`).catch(() => undefined);
  if (toTop) {
    const transcript = document.querySelector<HTMLElement>(".transcript");
    if (transcript) {
      transcript.scrollTop = 0;
      transcript.dispatchEvent(new Event("scroll"));
    }
  }
  // Ticket 31 : jouées dans l'appel qui ouvre la prochaine boîte (son `useEffect`), après son focus.
  if (atBoxOpen) {
    onNextBoxOpen(() => {
      if (atBoxOpen.click !== undefined) clickBox(atBoxOpen.click);
      press(atBoxOpen.keys ?? []);
    });
  }
  if (clickText !== undefined) clicked = userClick(clickText, within);
  if (kernelClick !== undefined) clicked = clickElement(kernelTarget(kernelClick));
  if (toEnd) {
    const transcript = document.querySelector<HTMLElement>(".transcript");
    if (transcript) {
      transcript.scrollTop = transcript.scrollHeight;
      transcript.dispatchEvent(new Event("scroll"));
    }
  }
  if (type !== undefined) {
    // Comme une frappe dans un champ contrôlé par React : la valeur, puis l'événement `input`.
    const composer = document.querySelector<HTMLTextAreaElement>(COMPOSER);
    if (composer) {
      composer.focus();
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(composer, type);
      composer.dispatchEvent(new Event("input", { bubbles: true }));
    }
  }
  if (focus === "box") document.querySelector<HTMLElement>(BOX)?.focus();
  if (focus === "none") (document.activeElement as HTMLElement | null)?.blur();
  press(keys ?? []);
  if (click !== undefined) clickBox(click);
}

onHostMessage((message) => {
  if (message.type === "probe") post({ type: "probeResult", probe: probe() });
  // Ticket 48 (finitions) : `rules` se lit dans la réponse de `probeInput`.
  if (message.type === "probeInput") {
    act(message.input);
    // Laisse React traiter l'action avant de lire la page.
    setTimeout(() => post({ type: "probeResult", probe: probe(message.input.look, message.input.rules) }), 50);
  }
});
