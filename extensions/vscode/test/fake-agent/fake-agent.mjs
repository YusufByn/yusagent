#!/usr/bin/env node
// Agent ACP factice pour les tests de l'extension (ticket 24, PR 2) : rejoue des trames de la forme
// du pont (`crates/pa-daemon/src/acp/`) et enregistre chaque trame reçue. Aucun modèle.
//
// Pilotage : variable FAKE_ACP_DIR (dossier existant).
// - `<dir>/scenario.json` (facultatif), lu à chaque lancement : { "permissions": "manual" | "auto" | null,
//   "protocolVersion": 1 } ; `permissions` absent : « auto », comme le pont sans réglage (ticket 30) ;
// - `<dir>/received-<pid>.jsonl` : chaque ligne reçue, telle quelle ;
// - `<dir>/starts.log` : une ligne par lancement (pid, cwd, arguments).
// Le comportement d'un prompt dépend de son texte (voir `onPrompt`).

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

const dir = process.env.FAKE_ACP_DIR;
const scenario =
  dir && existsSync(join(dir, "scenario.json"))
    ? JSON.parse(readFileSync(join(dir, "scenario.json"), "utf8"))
    : {};
if (dir) {
  appendFileSync(
    join(dir, "starts.log"),
    JSON.stringify({
      pid: process.pid,
      cwd: process.cwd(),
      argv: process.argv.slice(2),
      // PR 3 : les variables du kernel reçues (l'extension retire PRIME_AGENT_KERNEL_PYTHON).
      kernelPython: process.env.PRIME_AGENT_KERNEL_PYTHON ?? null,
      kernelVenv: process.env.PRIME_AGENT_KERNEL_VENV ?? null,
    }) + "\n",
  );
}

const SESSION_ID = "fake-session-1";
// Ticket 28 : identifiant du fichier de session, un par lancement (comme le démon).
const FILE_ID = `fake-file-${process.pid}`;
const config = [
  {
    id: "model",
    name: "Model",
    type: "select",
    category: "model",
    // Ticket 31 (X3, C7) : la valeur opaque du pont, la paire sérialisée (`config_options.rs`, `model_value`).
    currentValue: '["capture","model-a"]',
    options: [
      { value: '["capture","model-a"]', name: "Model A (capture)" },
      { value: '["capture","model-b"]', name: "Model B (capture)" },
    ],
  },
  {
    id: "thought_level",
    name: "Reasoning effort",
    type: "select",
    category: "thought_level",
    currentValue: "high",
    options: ["off", "low", "medium", "high", "xhigh"].map((level) => ({ value: level, name: level })),
  },
];
// Ticket 48 (favoris et glyphes, §22.8-22.9) : `scenario.models` à `"catalogue"`, des modèles de
// plusieurs fournisseurs ; le modèle actif (Claude Opus 4.5) n'est pas un favori par défaut.
if (scenario.models === "catalogue") {
  const pair = (provider, id, name) => ({ value: JSON.stringify([provider, id]), name: `${name} (${provider})` });
  config[0].currentValue = JSON.stringify(["anthropic", "claude-opus-4-5"]);
  config[0].options = [
    pair("anthropic", "claude-opus-5-5", "Claude Opus 5.5"),
    pair("anthropic", "claude-sonnet-5-5", "Claude Sonnet 5.5"),
    pair("anthropic", "claude-opus-4-5", "Claude Opus 4.5"),
    pair("openai-codex", "gpt-6.2-sol", "GPT-6.2 Sol"),
    pair("openai-codex", "gpt-5.1", "GPT-5.1"),
    pair("capture", "model-a", "Model A"),
  ];
}
const permissions = scenario.permissions === undefined ? "auto" : scenario.permissions;
if (permissions !== null) {
  config.push({
    id: "permissions",
    name: "Permissions",
    type: "select",
    category: "mode",
    currentValue: permissions,
    options: [
      { value: "manual", name: "Ask before each tool call" },
      { value: "auto", name: "Run tool calls without asking (no sandbox)" },
    ],
  });
}

const send = (message) => process.stdout.write(JSON.stringify({ jsonrpc: "2.0", ...message }) + "\n");
const respond = (id, result) => send({ id, result });
const fail = (id, code, message, data) => send({ id, error: { code, message, ...(data ? { data } : {}) } });
// `_meta` de notre pont (`crates/pa-daemon/src/acp/meta.rs`) : tour du prompt en cours, ordre.
let promptTurnId = 0;
let eventSequence = 0;
// PR 3 : trames comparées champ par champ à celles du binaire de `main` 1b96bb645 (capture du
// 21/11/2026, ticket 24, « PR 3, trames de l'agent factice ») : `_yus/*` du corps gardé à côté de
// l'espace du pont ; `prime` ajoute des champs dans cet espace (`ipython.diffCount`, `phase`…).
const update = ({ prime, ...body }) =>
  send({
    method: "session/update",
    params: {
      sessionId: SESSION_ID,
      update: {
        ...body,
        _meta: {
          ...body._meta,
          "ai.primeintellect.prime-agent": { promptTurnId, eventSequence: ++eventSequence, phase: "event", ...prime },
        },
      },
    },
  });
// Comme le pont : un `messageId` par message de l'agent (`prime-agent-assistant-<n>`).
const chunk = (text, kind = "agent_message_chunk") =>
  update({ sessionUpdate: kind, messageId: `prime-agent-assistant-${promptTurnId}`, content: { type: "text", text } });
// Fin d'un tour de prompt réussi, comme le pont (`crates/pa-daemon/src/acp/daemon.rs:1592-1620`) :
// `responseBoundary`, l'enveloppe de quiescence, `terminalQuiescence`, puis la réponse.
const finish = (id) => {
  update({ sessionUpdate: "session_info_update", prime: { phase: "responseBoundary", outcome: "result", terminalQuiescenceExpected: true } });
  update({ sessionUpdate: "session_info_update", prime: { quiescence: { outstandingSubagents: 0, remainingAutonomousContinuations: 0 } } });
  update({
    sessionUpdate: "session_info_update",
    prime: { phase: "terminalQuiescence", outcome: "result", quiescence: { outstandingSubagents: 0, remainingAutonomousContinuations: 0 } },
  });
  respond(id, { stopReason: "end_turn" });
};
const later = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
// Ticket 25 : le pont publie `turnStart` avant le contenu de chaque tour (`ya_turns.rs`).
const turnStart = (start) => update({ sessionUpdate: "session_info_update", prime: { turnStart: start } });
// Ticket 25 : un tour lancé par l'agent (avis `[bash-done]`) : son propre identifiant, `turnStart`,
// son contenu ; `settle` le ferme comme le pont (frontière puis enveloppe, aucune réponse).
const wake = () => {
  promptTurnId += 1;
  turnStart({ origin: "wake", wake: "bash" });
};
const settle = () => {
  update({ sessionUpdate: "session_info_update", prime: { phase: "responseBoundary", outcome: "result", terminalQuiescenceExpected: true } });
  update({ sessionUpdate: "session_info_update", prime: { quiescence: { outstandingSubagents: 0, remainingAutonomousContinuations: 0 } } });
  update({
    sessionUpdate: "session_info_update",
    prime: { phase: "terminalQuiescence", outcome: "result", quiescence: { outstandingSubagents: 0, remainingAutonomousContinuations: 0 } },
  });
};

/** Requêtes de l'agent vers le client en attente de réponse : id → résolution. */
const waiting = new Map();
let cancelled = null;
let nextRequest = 0;
// Ticket 39 : le tour qui prend les messages envoyés pendant lui (`_yus/session/steer`,
// `crates/pa-daemon/src/acp/ya_turns/steer.rs`) : son identifiant, et ce qu'il fait des messages.
let steerable = null;
const steered = [];

function askPermission(toolCallId) {
  // Préfixe des identifiants du pont (`ID_PREFIX`, `crates/pa-daemon/src/acp/ya_permissions.rs`).
  const id = `ya-permission-${++nextRequest}`;
  send({
    id,
    method: "session/request_permission",
    params: {
      sessionId: SESSION_ID,
      toolCall: { toolCallId, status: "pending" },
      options: [
        { optionId: "allow-once", name: "Allow", kind: "allow_once" },
        { optionId: "reject-once", name: "Reject", kind: "reject_once" },
      ],
    },
  });
  return { id, answer: new Promise((resolve) => waiting.set(id, resolve)) };
}

/** Une cellule `edit()` : `a.txt` laissé à `after`, `neuf.txt` créé, diffs à la forme du pont. */
function editCell(id, after) {
  const cwd = process.cwd();
  writeFileSync(join(cwd, "a.txt"), after);
  writeFileSync(join(cwd, "neuf.txt"), "nouveau\n");
  const code = "await edit('a.txt', 'deux', 'DEUX')\nawait edit('neuf.txt', '', 'nouveau\\n')";
  update({ sessionUpdate: "tool_call", toolCallId: "call-d", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
  update({
    sessionUpdate: "tool_call_update",
    toolCallId: "call-d",
    status: "completed",
    content: [
      { type: "content", content: { type: "text", text: `Edited ${cwd}/a.txt` } },
      { type: "diff", path: `${cwd}/a.txt`, oldText: "deux", newText: "DEUX", _meta: { "_yus/startLine": 2, "_yus/startColumn": 0 } },
      { type: "diff", path: `${cwd}/neuf.txt`, newText: "nouveau\n", _meta: { "_yus/startLine": 1, "_yus/startColumn": 0 } },
    ],
    prime: { ipython: { diffCount: 2 } },
  });
  return finish(id);
}

// Ticket 48 (PR C, C1) : le tour des maquettes MixedWorking et MixedDone, cellule par cellule :
// lecture (sortie numérotée de `read()`, lignes 30 à 60), texte de l'agent, commande sortie en erreur,
// modification ; puis une commande en cours (`metro`), ou une commande réussie et la réponse (`fini`).
async function metroTurn(id, fini) {
  const cwd = process.cwd();
  const done = (toolCallId, code, content, meta) => {
    update({ sessionUpdate: "tool_call", toolCallId, title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
    update({ sessionUpdate: "tool_call_update", toolCallId, status: "completed", content, ...(meta && { _meta: meta }) });
  };
  chunk("je regarde le parseur", "agent_thought_chunk");
  const numbered = Array.from({ length: 31 }, (_, at) => `${String(30 + at).padStart(6)}\tligne ${30 + at}`).join("\n");
  done("call-m1", 'print(read("src/parser.py", 30, 31))', [{ type: "content", content: { type: "text", text: `${numbered}\n` } }]);
  chunk("Le test échoue sur les lignes vides.");
  done("call-m2", "r = await bash('pytest tests/test_parser.py -q')", [], {
    "_yus/bashRuns": [{ command: "pytest tests/test_parser.py -q", exitCode: 1, output: "F.......\nFAILED tests/test_parser.py::test_blank_lines\n", durationMs: 2100 }],
  });
  mkdirSync(join(cwd, "src"), { recursive: true });
  writeFileSync(join(cwd, "src", "parser.py"), "for line in text.splitlines():\n    if line.strip():\n        items.append(line)\n");
  done("call-m3", "await edit('src/parser.py', '    items.append(line)\\n', '    if line.strip():\\n        items.append(line)\\n')", [
    { type: "content", content: { type: "text", text: `Edited ${cwd}/src/parser.py` } },
    { type: "diff", path: `${cwd}/src/parser.py`, oldText: "    items.append(line)\n", newText: "    if line.strip():\n        items.append(line)\n", _meta: { "_yus/startLine": 2, "_yus/startColumn": 0 } },
  ]);
  if (!fini) {
    update({ sessionUpdate: "tool_call", toolCallId: "call-m4", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code: "await bash('pytest -q')" } });
    await new Promise((resolve) => (cancelled = resolve));
    return respond(id, { stopReason: "cancelled" });
  }
  done("call-m4", "await bash('pytest -q')", [], { "_yus/bashRuns": [{ command: "pytest -q", exitCode: 0, output: "........\n8 passed\n", durationMs: 31800 }] });
  chunk("Les lignes vides sont ignorées ; les 8 tests passent.");
  return finish(id);
}

async function onPrompt(id, text) {
  switch (text) {
    // Ticket 48 (PR C1, contrôle de Yusuf, point 3) : du code en ligne dans la réponse.
    case "code en ligne":
      // Deux lignes (saut de ligne forcé), du code en ligne sur chacune (contrôle de Yusuf : pastilles qui se touchaient).
      chunk("Le correctif : `parse()` ignore les lignes vides.  \nLe test `test_parse_empty` le vérifie.");
      return finish(id);
    // Ticket 48 (PR C2) : une cellule qui modifie un fichier puis relance une commande (Q-C2-4).
    case "modifie et relance": {
      const cwd = process.cwd();
      mkdirSync(join(cwd, "src"), { recursive: true });
      writeFileSync(join(cwd, "src", "parser.py"), "for line in text.splitlines():\n    if line.strip():\n        items.append(line)\n");
      const code = "await edit('src/parser.py', '    items.append(line)\\n', '    if line.strip():\\n        items.append(line)\\n')\nr = await bash('pytest -q')";
      update({ sessionUpdate: "tool_call", toolCallId: "call-er", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-er",
        status: "completed",
        content: [
          { type: "content", content: { type: "text", text: `Edited ${cwd}/src/parser.py` } },
          { type: "diff", path: `${cwd}/src/parser.py`, oldText: "    items.append(line)\n", newText: "    if line.strip():\n        items.append(line)\n", _meta: { "_yus/startLine": 2, "_yus/startColumn": 0 } },
        ],
        _meta: { "_yus/bashRuns": [{ command: "pytest -q", exitCode: 0, output: "........\n8 passed\n", durationMs: 2000 }] },
      });
      chunk("Corrigé et relancé.");
      return finish(id);
    }
    // Ticket 48 (PR C2) : une cellule qui crée un fichier (Undo depuis l'instantané : à la corbeille).
    case "crée un fichier": {
      const cwd = process.cwd();
      mkdirSync(join(cwd, "src"), { recursive: true });
      writeFileSync(join(cwd, "src", "neuf.py"), "un\ndeux\n");
      const code = "await edit('src/neuf.py', '', 'un\\ndeux\\n')";
      update({ sessionUpdate: "tool_call", toolCallId: "call-cr", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-cr",
        status: "completed",
        content: [{ type: "diff", path: `${cwd}/src/neuf.py`, newText: "un\ndeux\n", _meta: { "_yus/startLine": 1, "_yus/startColumn": 0 } }],
      });
      chunk("Fichier créé.");
      return finish(id);
    }
    // Retour 1 de Yusuf (contrôle de C2) : une cellule qui réécrit un fichier à l'identique (déjà corrigé).
    case "réécrit à l'identique": {
      const cwd = process.cwd();
      mkdirSync(join(cwd, "src"), { recursive: true });
      writeFileSync(join(cwd, "src", "calc.py"), "x = 1\n");
      const code = "await edit('src/calc.py', 'x = 1\\n', 'x = 1\\n')";
      update({ sessionUpdate: "tool_call", toolCallId: "call-id", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-id",
        status: "completed",
        content: [{ type: "diff", path: `${cwd}/src/calc.py`, oldText: "x = 1\n", newText: "x = 1\n", _meta: { "_yus/startLine": 1, "_yus/startColumn": 0 } }],
      });
      chunk("Rien à changer.");
      return finish(id);
    }
    // Retour 3 de Yusuf : deux lignes ajoutées à un fichier existant, aucune retirée.
    case "ajoute des lignes": {
      const cwd = process.cwd();
      mkdirSync(join(cwd, "src"), { recursive: true });
      writeFileSync(join(cwd, "src", "notes.py"), "a = 1\nb = 2\nc = 3\n");
      const code = "await edit('src/notes.py', 'a = 1\\n', 'a = 1\\nb = 2\\nc = 3\\n')";
      update({ sessionUpdate: "tool_call", toolCallId: "call-aj", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-aj",
        status: "completed",
        content: [{ type: "diff", path: `${cwd}/src/notes.py`, oldText: "a = 1\n", newText: "a = 1\nb = 2\nc = 3\n", _meta: { "_yus/startLine": 1, "_yus/startColumn": 0 } }],
      });
      chunk("Lignes ajoutées.");
      return finish(id);
    }
    // Retour 2 de Yusuf : une commande tuée par Stop ; le pont la rend en erreur (code de sortie du signal).
    case "commande arrêtée": {
      const code = "await bash('sleep 30')";
      update({ sessionUpdate: "tool_call", toolCallId: "call-sl", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
      await new Promise((resolve) => (cancelled = resolve));
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-sl",
        status: "failed",
        content: [{ type: "content", content: { type: "text", text: "KeyboardInterrupt" } }],
        _meta: { "_yus/bashRuns": [{ command: "sleep 30", exitCode: -15, output: "", durationMs: 4000 }] },
      });
      return respond(id, { stopReason: "cancelled" });
    }
    // C3, point 1 (contrôle de C2) : `read()` d'un fichier nommé par une variable, sur la même ligne.
    case "lit par variable": {
      const code = "p='calc.py'; print(read(p))";
      update({ sessionUpdate: "tool_call", toolCallId: "call-lv", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-lv",
        status: "completed",
        content: [{ type: "content", content: { type: "text", text: "     1\tdef add(a, b):\n     2\t    return a + b\n" } }],
      });
      chunk("Lu.");
      return finish(id);
    }
    case "métro":
      return metroTurn(id, false);
    case "métro fini":
      return metroTurn(id, true);
    // Ticket 43 (PR 3b) : le pont publie `turnStart`, prend le premier instantané, puis le prompt part.
    case "premier instantané":
      await later(400);
      chunk("Instantané pris");
      return finish(id);
    // Ticket 43 (PR 4, défauts 1 à 4) : trois variables, aucune commande ; puis une cellule de 4 s,
    // pendant laquelle chaque aperçu est refusé (`busy`), comme le kernel.
    case "variables":
      kernelChanged({ commands: [], variables: KERNEL_VARIABLES });
      chunk("Variables créées");
      return finish(id);
    case "cellule lente":
      kernelBusyUntil = Date.now() + 4000;
      chunk("Cellule lancée");
      return finish(id);
    // Ticket 43 (PR 4) : un serveur laissé tourner et une variable, au panneau du kernel.
    case "serveur":
      kernelChanged({ commands: [KERNEL_SERVER], variables: [{ name: "x", type: "int", rev: "1", value: "1" }] });
      chunk("Serveur lancé");
      return finish(id);
    case "bonjour":
      chunk("Bon");
      await later(20);
      chunk("jour");
      return finish(id);
    case "pense":
      chunk("je réfléchis", "agent_thought_chunk");
      chunk("ok");
      return finish(id);
    // Ticket 48 (PR logo, animé) : une réflexion qui dure jusqu'à « Stop » : le logo en réflexion.
    case "réfléchit": {
      chunk("je pèse les options", "agent_thought_chunk");
      await new Promise((resolve) => (cancelled = resolve));
      return respond(id, { stopReason: "cancelled" });
    }
    case "outil":
      update({ sessionUpdate: "tool_call", toolCallId: "call-1", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code: "print(1)" } });
      update({ sessionUpdate: "tool_call_update", toolCallId: "call-1", status: "completed" });
      chunk("fait");
      return finish(id);
    // Ticket 55 (réponses 4 et 5) : un tour fini sans texte de réponse, avec une cellule ou sans rien ; un tour
    // qui a répondu puis attend « Stop ».
    case "cellule sans réponse":
      update({ sessionUpdate: "tool_call", toolCallId: "call-n", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code: "print(1)" } });
      update({ sessionUpdate: "tool_call_update", toolCallId: "call-n", status: "completed" });
      return finish(id);
    case "sans réponse":
      return finish(id);
    case "répond puis attend": {
      chunk("Je réponds");
      await new Promise((resolve) => (cancelled = resolve));
      return respond(id, { stopReason: "cancelled" });
    }
    // Ticket 48 (PR B) : une cellule `bash('pytest -q')` qui tourne jusqu'à « Stop » : bloc d'état Working.
    case "travaille": {
      update({ sessionUpdate: "tool_call", toolCallId: "call-w", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code: "await bash('pytest -q')" } });
      await new Promise((resolve) => (cancelled = resolve));
      return respond(id, { stopReason: "cancelled" });
    }
    case "lent": {
      chunk("Je commence");
      update({ sessionUpdate: "tool_call", toolCallId: "call-2", title: "Python cell", kind: "execute", status: "pending", rawInput: { code: "1" } });
      const request = askPermission("call-2");
      await new Promise((resolve) => (cancelled = resolve));
      await Promise.race([request.answer, later(2000)]);
      return respond(id, { stopReason: "cancelled" });
    }
    case "retire": {
      update({ sessionUpdate: "tool_call", toolCallId: "call-3", title: "Python cell", kind: "execute", status: "pending", rawInput: { code: "2" } });
      const request = askPermission("call-3");
      await later(100);
      send({ method: "$/cancel_request", params: { requestId: request.id } });
      await request.answer;
      update({ sessionUpdate: "tool_call_update", toolCallId: "call-3", status: "in_progress" });
      // La cellule tourne un moment : l'état `running` de la carte se voit (PR 3, défaut 3).
      await later(150);
      update({ sessionUpdate: "tool_call_update", toolCallId: "call-3", status: "completed" });
      chunk("retirée");
      return finish(id);
    }
    // Ticket 48 (PR D, §20) : jetons et cache par requête, comme le pont (`_yus/usage`, une trame par réponse du
    // modèle) : deux cellules puis la réponse. « jetons » : un fournisseur qui renvoie le cache ; « jetons sans
    // cache » : un de la liste du pont (Mistral) ; « jetons miss » : rien lu du cache (0 %).
    case "jetons":
    case "jetons sans cache":
    case "jetons miss": {
      const cache = text !== "jetons sans cache";
      const miss = text === "jetons miss";
      const window = miss ? 200_000 : 1_000_000;
      const usage = (input, cacheRead, cacheWrite, output, stopReason) =>
        update({ sessionUpdate: "session_info_update", _meta: { "_yus/usage": { input, output, cacheRead, cacheWrite, cache, window, stopReason } } });
      const cell = (toolCallId, code) => {
        update({ sessionUpdate: "tool_call", toolCallId, title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
        update({ sessionUpdate: "tool_call_update", toolCallId, status: "completed", content: [{ type: "content", content: { type: "text", text: "ok\n" } }] });
      };
      if (miss) usage(4000, 0, 0, 50, "toolUse");
      else usage(1000, 0, 3000, 50, "toolUse");
      cell("call-j1", "print('ok')");
      if (miss) usage(4100, 0, 0, 20, "stop");
      else usage(200, 3800, 100, 20, "toolUse");
      if (!miss) {
        cell("call-j2", "print('ok')");
        usage(2700, 366300, 1000, 1150, "stop");
      }
      chunk("Fini.");
      return finish(id);
    }
    // Ticket 48 (réflexion visible, §21) : début et fin de chaque bloc de réflexion, comme le pont (`_yus/thinking`,
    // `crates/pa-daemon/src/acp/ya_thinking.rs`). « réflexion » : un bloc avec texte en Markdown, une cellule, un bloc
    // vide (openai-codex, `reasoningSummary` off) entre deux cellules, un bloc avec texte après la dernière, la
    // réponse. « réflexion en cours » : un bloc avec texte qui dure jusqu'à « Stop » ; « réflexion vide en cours » :
    // un bloc sans texte qui dure jusqu'à « Stop ».
    case "réflexion":
    case "réflexion en cours":
    case "réflexion vide en cours": {
      const edge = (state) => update({ sessionUpdate: "session_info_update", _meta: { "_yus/thinking": { state } } });
      const cell = (toolCallId, code) => {
        update({ sessionUpdate: "tool_call", toolCallId, title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
        update({ sessionUpdate: "tool_call_update", toolCallId, status: "completed", content: [{ type: "content", content: { type: "text", text: "ok\n" } }] });
      };
      if (text !== "réflexion") {
        cell("call-rc", "print(read('notes.txt'))");
        edge("start");
        if (text === "réflexion en cours") {
          chunk("je regarde le fichier notes.txt\n", "agent_thought_chunk");
          chunk("puis je compte ses lignes", "agent_thought_chunk");
        }
        await new Promise((resolve) => (cancelled = resolve));
        return respond(id, { stopReason: "cancelled" });
      }
      edge("start");
      chunk("**Je lis le fichier.**", "agent_thought_chunk");
      await later(1100);
      edge("end");
      cell("call-r1", "print(read('notes.txt'))");
      edge("start");
      await later(1100);
      edge("end");
      cell("call-r2", "await bash('wc -l notes.txt')");
      edge("start");
      chunk("je conclus", "agent_thought_chunk");
      edge("end");
      chunk("Trois lignes.");
      return finish(id);
    }
    // Ticket 48 (C3, retours 2 et 5 du contrôle) : une réponse avec du code en ligne et un bloc ```, des `==` et `!=`.
    case "bloc de code":
      chunk("Compare `a == b` :\n\n```python\nif a == b and c != d:\n    pass\n```\n\nFin.");
      return finish(id);
    // Ticket 48 (C3, retour 3 du contrôle) : une commande qui plante ; la cellule réimprime sa sortie puis son code de sortie.
    case "trace": {
      const code = "r = await bash('python t.py')\nprint(r.output)\nprint(r.exit_code)";
      const trace = 'Traceback (most recent call last):\n  File "t.py", line 1, in <module>\nZeroDivisionError: division by zero\n';
      update({ sessionUpdate: "tool_call", toolCallId: "call-tr", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-tr",
        status: "completed",
        content: [{ type: "content", content: { type: "text", text: `${trace}1\n` } }],
        _meta: { "_yus/bashRuns": [{ command: "python t.py", exitCode: 1, output: trace, durationMs: 40 }] },
      });
      chunk("Le script plante.");
      return finish(id);
    }
    // Ticket 48 (C3, retour 1 du contrôle de C3) : une cellule en erreur dont la trace dépasse la hauteur du
    // bloc (comme celle de Yusuf, `ya_hints.py`) ; la commande a aussi une longue sortie. La dernière ligne compte.
    case "trace longue": {
      const code = "r = await bash('python3 t.py'); report(r)";
      const frames = Array.from({ length: 12 }, (_, at) => `  File "/k/rlm/ya_hints.py", line ${at + 40}, in _frame_${at}\n    _missing(self, name)\n`).join("\n");
      const trace = `Traceback (most recent call last):\n\n${frames}\nAttributeError: 'BashResult' object has no attribute 'stdout'\n`;
      const output = `${Array.from({ length: 30 }, (_, at) => `ligne ${at + 1}`).join("\n")}\nAssertionError: x vaut 1\n`;
      update({ sessionUpdate: "tool_call", toolCallId: "call-tl", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-tl",
        status: "failed",
        content: [{ type: "content", content: { type: "text", text: trace } }],
        _meta: { "_yus/bashRuns": [{ command: "python3 t.py", exitCode: 1, output, durationMs: 50 }] },
      });
      chunk("Le script plante.");
      return finish(id);
    }
    // Ticket 48 (C3, retour 2 du contrôle de C3) : une cellule qui ne fait qu'un edit() ; le REPL affiche sa valeur (repr).
    case "edit seul": {
      const cwd = process.cwd();
      writeFileSync(join(cwd, "mul.py"), "def mul(a, b):\n    return a * b\n");
      const code = "await edit('mul.py', '    return a + b', '    return a * b')";
      update({ sessionUpdate: "tool_call", toolCallId: "call-es", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-es",
        status: "completed",
        content: [
          { type: "content", content: { type: "text", text: `'Edited ${cwd}/mul.py\\n     1\\tdef mul(a, b):\\n     2\\t    return a * b\\n     3\\t'` } },
          { type: "diff", path: `${cwd}/mul.py`, oldText: "    return a + b", newText: "    return a * b", _meta: { "_yus/startLine": 2, "_yus/startColumn": 0 } },
        ],
      });
      chunk("Corrigé.");
      return finish(id);
    }
    // PR 3 : une cellule finie avec les données de carte du pont (`ya_cell_display.rs`) : deux
    // `bash()` lus (le second sorti en 1), un `edit()` d'un fichier existant, un fichier créé.
    case "carte": {
      const code = "r = await bash('echo lu')\nawait bash('false')\nawait edit('src/a.py', 'x = 1\\n', 'x = 2\\n')\nawait edit('neuf.txt', '', 'un\\ndeux\\n')";
      update({ sessionUpdate: "tool_call", toolCallId: "call-c", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code } });
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-c",
        status: "completed",
        content: [
          { type: "content", content: { type: "text", text: "Edited a.py" } },
          { type: "diff", path: `${process.cwd()}/src/a.py`, oldText: "x = 1\n", newText: "x = 2\n", _meta: { "_yus/startLine": 3, "_yus/startColumn": 0 } },
          { type: "diff", path: `${process.cwd()}/neuf.txt`, newText: "un\ndeux\n", _meta: { "_yus/startLine": 1, "_yus/startColumn": 0 } },
        ],
        _meta: {
          "_yus/bashRuns": [
            { command: "echo lu", exitCode: 0, output: "lu\n", durationMs: 6 },
            { command: "false", exitCode: 1, output: "", durationMs: 3 },
          ],
        },
        prime: { ipython: { diffCount: 2 } },
      });
      return finish(id);
    }
    // Ticket 48 : deux cellules de suite (un `bash()`, puis du Python), puis la réponse : le tour fini
    // se replie en « Worked for … · 2 cells », les cellules en « Ran 2 Python cells », la première
    // carte lit « Ran ls ».
    case "en-têtes": {
      update({ sessionUpdate: "tool_call", toolCallId: "call-h1", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code: "await bash('ls')" } });
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-h1",
        status: "completed",
        content: [{ type: "content", content: { type: "text", text: "a.txt\n" } }],
        _meta: { "_yus/bashRuns": [{ command: "ls", exitCode: 0, output: "a.txt\n", durationMs: 4 }] },
      });
      update({ sessionUpdate: "tool_call", toolCallId: "call-h2", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code: "print(2)" } });
      update({ sessionUpdate: "tool_call_update", toolCallId: "call-h2", status: "completed" });
      chunk("fait");
      return finish(id);
    }
    // PR 3 : une cellule refusée, comme le pont la termine (`failed`, texte fixe), puis fin du tour (D7).
    case "refus":
      update({ sessionUpdate: "tool_call", toolCallId: "call-r", title: "Python cell", kind: "execute", status: "pending", rawInput: { code: "await bash('rm -rf build')" } });
      update({
        sessionUpdate: "tool_call_update",
        toolCallId: "call-r",
        status: "failed",
        content: [{ type: "content", content: { type: "text", text: "[permission-denied] The user declined this cell; nothing was executed." } }],
      });
      return finish(id);
    // PR 3 : une demande d'accord à laquelle la boîte répond ; la suite comme le pont
    // (`crates/pa-cli/tests/ya_permissions_acp_e2e.rs:400-434`, trames capturées le 21/11/2026) :
    // accord → `in_progress` puis `completed` ; refus ou `cancelled` → `failed` avec le texte fixe,
    // et le tour s'arrête (D7).
    case "accord": {
      update({ sessionUpdate: "tool_call", toolCallId: "call-a", title: "Python cell", kind: "execute", status: "pending", rawInput: { code: "print('accord')" } });
      const request = askPermission("call-a");
      const result = await request.answer;
      if (result?.outcome?.outcome === "selected" && result.outcome.optionId === "allow-once") {
        update({ sessionUpdate: "tool_call_update", toolCallId: "call-a", status: "in_progress" });
        update({ sessionUpdate: "tool_call_update", toolCallId: "call-a", status: "completed", content: [{ type: "content", content: { type: "text", text: "accord\n" } }] });
        chunk("autorisée");
      } else {
        update({
          sessionUpdate: "tool_call_update",
          toolCallId: "call-a",
          status: "failed",
          content: [{ type: "content", content: { type: "text", text: "[permission-denied] The user declined this cell; nothing was executed." } }],
        });
      }
      return finish(id);
    }
    // PR 3, étape 4 : une cellule qui modifie `a.txt` (`deux` → `DEUX`, ligne 2) et crée `neuf.txt`,
    // fichiers écrits dans le dossier de travail comme le ferait le kernel, puis les diffs du pont.
    case "diff":
      return editCell(id, "un\nDEUX\ntrois\n");
    // PR 3, étape 4 (demande de Yusuf) : `edit()` puis `bash("sed -i 's/DEUX/Deux/' a.txt")` sur le
    // même fichier : le texte de l'edit n'est plus à sa ligne, « Rejeter » est impossible.
    case "diffsed":
      return editCell(id, "un\nDeux\ntrois\n");
    case "auth":
      return fail(id, -32603, "Internal error", {
        details: "No API key found for capture",
        kind: "authentication",
        category: "authentication",
        retryable: false,
      });
    case "sanscle":
      // Forme relevée sur le vrai binaire sans identifiant (main 1b96bb645) : kind « other ».
      return fail(id, -32603, "Internal error", {
        details: "yusagent turn failed: No API key found for amazon-bedrock.\n\nUse /login to log into a provider via OAuth or API key. See:\n  /x/docs/providers.md\n  /x/docs/models.md",
        kind: "other",
        category: "other",
        retryable: false,
      });
    case "crash":
      process.exit(3);
      return;
    // Ticket 25 : le prompt finit, puis l'agent se réveille seul (avis `[bash-done]`).
    case "réveil":
      chunk("lancé");
      finish(id);
      await later(200);
      wake();
      chunk("réveil fini");
      return settle();
    // Ticket 25 (T4) : Stop pendant un réveil n'arrête que ce tour (`abort_and_send_queued`) : pas
    // de frontière pour lui, puis l'avis resté en file réveille l'agent de nouveau.
    case "réveil-lent":
      chunk("lancé");
      finish(id);
      await later(200);
      wake();
      chunk("réveil en cours");
      await new Promise((resolve) => (cancelled = resolve));
      await later(50);
      wake();
      chunk("second réveil");
      return settle();
    case "auto": {
      const option = config.find((candidate) => candidate.id === "permissions");
      if (option) option.currentValue = "auto";
      update({ sessionUpdate: "config_option_update", configOptions: config });
      return finish(id);
    }
    // Ticket 39 : une cellule longue, jusqu'à un message envoyé pendant le tour ou un Stop. Comme le
    // pont : le message rejoint le tour (`turnStart` `steer`, même `promptTurnId`), sa réponse
    // suit, puis la fin du tour ; un Stop arrête le tour sans le prendre.
    case "longue": {
      update({ sessionUpdate: "tool_call", toolCallId: "call-l", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code: "await asyncio.sleep(20)" } });
      const taken = await new Promise((resolve) => {
        cancelled = () => resolve(null);
        steerable = { turn: promptTurnId, take: resolve };
      });
      steerable = null;
      cancelled = null;
      if (taken === null) {
        steered.length = 0;
        return respond(id, { stopReason: "cancelled" });
      }
      update({ sessionUpdate: "tool_call_update", toolCallId: "call-l", status: "completed" });
      for (const message of taken) {
        turnStart({ origin: "steer" });
        chunk(`pris : ${message}`);
      }
      return finish(id);
    }
    // Ticket 39 (E7) : le tour échoue après avoir accepté un message qu'il n'a pas pris, comme le pont
    // quand le run échoue (le worker vide la file de l'agent au règlement) : réponse d'erreur, pas de
    // `turnStart` `steer`.
    case "échoue": {
      update({ sessionUpdate: "tool_call", toolCallId: "call-e", title: "Python cell", kind: "execute", status: "in_progress", rawInput: { code: "1" } });
      await new Promise((resolve) => {
        steerable = { turn: promptTurnId, take: () => undefined, fail: resolve };
        setTimeout(resolve, 3000);
      });
      steerable = null;
      steered.length = 0;
      return fail(id, -32603, "Internal error", { details: "yusagent turn failed: scripted provider failure" });
    }
    default:
      chunk(`écho : ${text}`);
      return finish(id);
  }
}

/** Ticket 39 : `_yus/session/steer`, refus et réponses du pont (D2). */
function onSteer(id, params) {
  const text = (params?.prompt ?? []).map((block) => block.text ?? "").join("");
  const over = () => fail(id, -32603, "Internal error", { details: "The turn is over: send it as a prompt." });
  if (!steerable || params?.turn !== steerable.turn) return over();
  if (text.startsWith("/")) return fail(id, -32602, "Invalid params", { details: "A command cannot join a running turn." });
  // Un texte « refusé… » : le pont le refuse comme un tour fini (la fenêtre de fin de tour).
  if (text.startsWith("refusé")) return over();
  // Ticket 39 (E2) : `steerDelayMs` du scénario retarde la réponse ; le message est déjà dans la file.
  const delay = scenario.steerDelayMs ?? 0;
  if (delay > 0) setTimeout(() => respond(id, {}), delay);
  else respond(id, {});
  steered.push(text);
  const target = steerable;
  // E7 : le tour échoue sans le prendre.
  if (target.fail) {
    setTimeout(target.fail, 100);
    return;
  }
  // Le tour le prend à sa prochaine étape, sauf Stop d'ici là.
  setTimeout(() => {
    if (steerable === target) target.take(steered.splice(0));
  }, 300);
}

// Ticket 31 (X3) : les écrans skills, MCP et réglages, aux formes du pont
// (`crates/pa-daemon/src/acp/ya_resources.rs`, `ya_resources/settings.rs`), relevées par
// `bench/tools/capture/acp_frames.py` (cas C-resources) et comparées par `compare_frames.py`.
// L'état vit dans ce processus ; les fichiers des skills sous `<FAKE_ACP_DIR>/agent/skills`.
const SETTING_KEYS = [
  "compaction.enabled",
  "auxiliaryModel",
  "retry.enabled",
  "retry.maxRetries",
  "retry.baseDelayMs",
  "retry.provider.maxRetryDelayMs",
  "retry.failover.enabled",
  "retry.failover.maxRetries",
  "retry.failover.baseDelayMs",
  "retry.failover.maxDelayMs",
  "retry.provider.waitForUsage.pauseUntilReset",
  "retry.provider.waitForUsage.maxPauseMs",
  "retry.provider.waitForUsage.maxParks",
  "mcpServers",
];
const FROZEN = ["reasoningSummary", "bashWaitSeconds", "promptVersion", "codexSessionIdHeader", "existingTestsRule", "editTool", "shellTool"];
const PERMISSIONS_REFUSAL =
  "permissions is not set here: change it for this conversation with the permissions menu, or in ~/.yusagent/settings.json for every new session.";
/**
 * Défauts que donne le pont (`settings.rs`, `defaults` : getters du cœur sur des réglages vides,
 * ticket 31 C1), relevés par le test `the_view_gives_the_core_defaults` (run `ci` 45392710567).
 */
const SETTING_DEFAULTS = {
  "compaction.enabled": true,
  auxiliaryModel: null,
  "retry.enabled": true,
  "retry.maxRetries": 3,
  "retry.baseDelayMs": 2000,
  "retry.provider.maxRetryDelayMs": 60000,
  "retry.failover.enabled": true,
  "retry.failover.maxRetries": 3,
  "retry.failover.baseDelayMs": 1000,
  "retry.failover.maxDelayMs": 30000,
  "retry.provider.waitForUsage.pauseUntilReset": true,
  "retry.provider.waitForUsage.maxPauseMs": 86400000,
  "retry.provider.waitForUsage.maxParks": 8,
  mcpServers: null,
};
const settingValues = Object.fromEntries(SETTING_KEYS.map((key) => [key, null]));
const home = dir ?? process.cwd();
const skillFile = (root, name) => join(home, root, name, "SKILL.md");
const skills = [
  { name: "edit", description: "Edit files.", root: "builtin", source: "builtin", enabled: true },
  { name: "mcp", description: "Call MCP servers.", root: "builtin", source: "builtin", enabled: true },
];
/** Ce que le modèle sait (le prompt de l'ouverture et les annonces), fixé au premier prompt comme le moteur. */
let known = null;
const enabledSkills = () => skills.filter((skill) => skill.enabled).map((skill) => skill.name).sort();
const enabledServers = () =>
  Object.entries(settingValues.mcpServers ?? {})
    .filter(([, server]) => server?.enabled !== false)
    .map(([name]) => name)
    .sort();
const skillsView = () => ({
  skills: skills.map(({ name, description, root, source, enabled }) => ({
    name,
    description,
    path: skillFile(root, name),
    location: join(home, root, name),
    source,
    enabled,
    active: known ? known.skills.includes(name) : enabled,
  })),
  folders: [],
  // Comme le binaire de `main` : son skill fourni `factory` sans description (capture C-resources).
  problems: [{ message: "description is required", path: join(home, "builtin", "factory", "SKILL.md") }],
  restart: false,
});
const settingsView = () => ({ values: { ...settingValues }, defaults: { ...SETTING_DEFAULTS }, restart: [] });
const mcpView = () => ({
  servers: [
    ...Object.entries(settingValues.mcpServers ?? {}).map(([id, server]) => ({
      id,
      label: id,
      source: "user",
      status: server?.enabled === false ? "disabled" : "not_connected",
      signIn: false,
      signedIn: false,
    })),
    { id: "linear", label: "Linear", source: "catalog", status: "not_connected", signIn: true, signedIn: false },
    // Ticket 40 (R5) : un service du catalogue ajouté par jeton porte `token`, le libellé du champ
    // (`ya_resources.rs`, `server_row`).
    {
      id: "zoom",
      label: "Zoom",
      source: "catalog",
      status: tokens.has("zoom") ? "connected" : "not_connected",
      signIn: false,
      signedIn: tokens.has("zoom"),
      token: "Zoom token",
    },
  ],
});
/** Ticket 40 : les services ajoutés par jeton (`_yus/mcp/set_token`). */
const tokens = new Set();
const RESOURCE_METHODS = new Set([
  "_yus/settings/get",
  "_yus/settings/set",
  "_yus/skills/list",
  "_yus/skills/set",
  "_yus/skills/create",
  "_yus/skills/add_folder",
  "_yus/skills/remove_folder",
  "_yus/mcp/list",
  "_yus/mcp/set_token",
  "_yus/mcp/logout",
]);
const invalid = (id, details) => fail(id, -32602, "Invalid params", { details });

function setSetting(id, { key, value }) {
  if (key === "permissions") return invalid(id, PERMISSIONS_REFUSAL);
  if (FROZEN.includes(key)) return invalid(id, `${key} is fixed for each conversation when it starts: it is not set here.`);
  if (!SETTING_KEYS.includes(key)) return invalid(id, `unknown setting: ${key}`);
  settingValues[key] = value ?? null;
  return respond(id, settingsView());
}

function resources(id, method, params = {}) {
  switch (method) {
    case "_yus/settings/get":
      return respond(id, settingsView());
    case "_yus/settings/set":
      return setSetting(id, params);
    case "_yus/skills/list":
      return respond(id, skillsView());
    case "_yus/skills/set": {
      const skill = skills.find((candidate) => skillFile(candidate.root, candidate.name) === params.path);
      if (!skill) return invalid(id, `no skill at ${params.path}`);
      skill.enabled = params.enabled === true;
      return respond(id, skillsView());
    }
    case "_yus/skills/create": {
      if (skills.some((skill) => skill.name === params.name)) return invalid(id, `a skill named ${params.name} exists`);
      const file = skillFile("agent/skills", params.name);
      mkdirSync(join(home, "agent/skills", params.name), { recursive: true });
      writeFileSync(file, `---\nname: ${params.name}\ndescription: ${params.description}\n---\n`);
      skills.unshift({ name: params.name, description: params.description, root: "agent/skills", source: "user", enabled: true });
      return respond(id, { ...skillsView(), created: file });
    }
    case "_yus/skills/add_folder":
    case "_yus/skills/remove_folder":
      return respond(id, skillsView());
    case "_yus/mcp/set_token":
      if (typeof params.token !== "string" || !params.token.trim()) return invalid(id, "token must be a non-empty string");
      tokens.add(params.id);
      return respond(id, mcpView());
    case "_yus/mcp/list":
    case "_yus/mcp/logout":
      return respond(id, mcpView());
  }
}

// Ticket 40 (X5) : l'écran Providers et le login, aux formes du pont de R5
// (`crates/pa-daemon/src/acp/daemon/ya_providers.rs`, `row_value`, `Logins`) : réponses
// `{providers, outcome, message?}`, trames `_yus/providers/login_update` `{providerId, update}`,
// un login à la fois. `scenario.providers` : `"none"`, aucun fournisseur connecté.
const notify = (method, params) => send({ method, params });
/** Le `state` de l'URL de login, repérable dans les tests (aucun vrai fournisseur). */
const LOGIN_STATE = "x5-state-7d41c2";
const providerRows = [
  { id: "capture", name: "Capture", method: "apiKey", login: "apiKey", connected: scenario.providers !== "none", removable: scenario.providers !== "none" },
  { id: "openai-codex", name: "ChatGPT Plus/Pro (Codex Subscription)", method: "subscription", login: "browser", connected: false, removable: false },
  { id: "anthropic", name: "Anthropic", method: "apiKey", login: "apiKey", connected: false, removable: false },
  // Ticket 40 (X5) : la ligne Claude par abonnement est proposée comme les autres (décision 5 annulée).
  { id: "anthropic", name: "Anthropic (Claude Pro/Max)", method: "subscription", login: "browser", connected: false, removable: false },
];
const providersView = () => providerRows.map((row) => ({ ...row }));
/** Le login en cours : l'id de la requête `login`, le fournisseur, l'invite ouverte. */
let signIn = null;
const settled = (outcome, message) => ({ providers: providersView(), outcome, ...(message ? { message } : {}) });
const endSignIn = (outcome) => {
  const { id, providerId } = signIn;
  signIn = null;
  if (outcome === "done") {
    const row = providerRows.find((candidate) => candidate.id === providerId && candidate.login === "browser");
    if (row) Object.assign(row, { connected: true, removable: true });
  }
  respond(id, settled(outcome));
};

function providers(id, method, params = {}) {
  const providerId = typeof params.providerId === "string" ? params.providerId.trim() : "";
  switch (method) {
    case "_yus/providers/list":
    case "_yus/providers/reload":
      return respond(id, { providers: providersView() });
    case "_yus/providers/set_api_key": {
      const apiKey = typeof params.apiKey === "string" ? params.apiKey.trim() : "";
      if (!providerId || !apiKey) return invalid(id, "providerId and apiKey must be non-empty strings");
      const row = providerRows.find((candidate) => candidate.id === providerId && candidate.method === "apiKey");
      if (!row) return respond(id, settled("failed", "The key was not saved."));
      Object.assign(row, { connected: true, removable: true });
      return respond(id, settled("done"));
    }
    case "_yus/providers/logout": {
      if (!providerId) return invalid(id, "providerId must be a non-empty string");
      for (const row of providerRows.filter((candidate) => candidate.id === providerId && candidate.removable)) {
        Object.assign(row, { connected: false, removable: false });
      }
      return respond(id, settled("done"));
    }
    case "_yus/providers/login":
      if (!providerId) return invalid(id, "providerId must be a non-empty string");
      if (signIn) return fail(id, -32603, "Internal error", { details: "a sign-in is already running" });
      if (providerId !== "openai-codex") return respond(id, settled("failed", "This provider cannot be signed in to here."));
      signIn = { id, providerId, promptId: 1 };
      // Comme le flux Codex : l'URL (son `state`), puis le collage qui fait la course au navigateur.
      notify("_yus/providers/login_update", {
        providerId,
        update: { kind: "url", url: `https://auth.example.test/oauth/authorize?client_id=fake&state=${LOGIN_STATE}`, instructions: null },
      });
      notify("_yus/providers/login_update", {
        providerId,
        update: {
          kind: "prompt",
          promptId: 1,
          message: "Paste redirect URL below, or complete login in browser:",
          secret: false,
          allowEmpty: false,
          optional: true,
        },
      });
      return;
    case "_yus/providers/login_answer": {
      if (typeof params.promptId !== "number") return invalid(id, "promptId must be a number");
      if (!signIn) return invalid(id, "no sign-in is running");
      if (params.promptId !== signIn.promptId) return invalid(id, "no such prompt");
      const kind = params.answer?.kind;
      if (kind === "text" && !String(params.answer.value ?? "").trim()) return invalid(id, "the answer is empty");
      if (kind !== "text" && kind !== "dismiss") return invalid(id, "the answer does not fit the prompt");
      respond(id, {});
      return endSignIn(kind === "text" ? "done" : "cancelled");
    }
    case "_yus/providers/login_open":
      if (!signIn) return invalid(id, "no sign-in page to open");
      return respond(id, {});
    case "_yus/providers/login_cancel":
      if (signIn) endSignIn("cancelled");
      return;
    default:
      // `local_*` : le pont ne les sert pas (décision 6).
      if (id !== undefined) fail(id, -32601, "Method not found");
  }
}

/** Au début d'un prompt, comme le moteur (`ya_resource_notice`) : la différence avec ce que le modèle sait. */
function announce() {
  const now = { skills: enabledSkills(), servers: enabledServers() };
  if (!known) {
    known = now;
    return;
  }
  const minus = (a, b) => a.filter((name) => !b.includes(name));
  const details = {
    skills: { added: minus(now.skills, known.skills), changed: [], removed: minus(known.skills, now.skills) },
    mcp: { added: minus(now.servers, known.servers), removed: minus(known.servers, now.servers) },
  };
  known = now;
  const any = [details.skills.added, details.skills.removed, details.mcp.added, details.mcp.removed].some((list) => list.length > 0);
  if (any) update({ sessionUpdate: "session_info_update", _meta: { "_yus/notice": { kind: "resources", details } } });
}

// Ticket 43 (PR 4) : le panneau du kernel (`crates/pa-daemon/src/acp/ya_turns/kernel.rs`), de la forme du
// pont : un serveur laissé tourner, une variable. `scenario.kernelBusy` : un aperçu refusé (`busy`).
const KERNEL_SERVER = {
  id: "cmd-1",
  command: "python3 -m http.server 8000 --token ya43-command-text",
  startedAt: "2026-01-01T00:00:00Z",
  status: "running",
  exitCode: null,
  killed: false,
  ports: [8000],
};
let kernelKilled = false;
/** Ticket 43 (PR 4, défauts 1 à 4) : `alpha` long (40 lignes, coupé), `beta` et `gamma` courts. */
const KERNEL_VARIABLES = [
  { name: "alpha", type: "list", rev: "a1", value: "list of 5000" },
  { name: "beta", type: "int", rev: "b1", value: "2" },
  { name: "gamma", type: "int", rev: "c1", value: "3" },
];
const KERNEL_PREVIEWS = {
  x: { preview: "1", style: "code", truncated: false },
  alpha: { preview: Array.from({ length: 40 }, (_, i) => `[${i * 125}, ..., ${i * 125 + 124}]`).join("\n"), style: "code", truncated: true },
  beta: { preview: "2", style: "code", truncated: false },
  gamma: { preview: "3", style: "code", truncated: false },
};
/** La fin de la « cellule lente » : jusque-là, un aperçu est refusé (`busy`). */
let kernelBusyUntil = 0;
const kernelChanged = (lists) => send({ method: "_yus/kernel/changed", params: { sessionId: SESSION_ID, ...lists } });

function kernel(id, method, params = {}) {
  if (method === "_yus/kernel/watch") return;
  if (params.sessionId !== SESSION_ID) return fail(id, -32603, "Internal error", { details: "Session not found" });
  switch (method) {
    case "_yus/kernel/tail":
      if (params.id !== KERNEL_SERVER.id) return fail(id, -32603, "Internal error", { details: "Unknown command" });
      return respond(id, { tail: "Serving HTTP on 127.0.0.1 port 8000\n" });
    case "_yus/kernel/kill": {
      const killed = params.id === KERNEL_SERVER.id && !kernelKilled;
      kernelKilled = kernelKilled || killed;
      respond(id, { killed });
      if (killed) kernelChanged({ commands: [{ ...KERNEL_SERVER, status: "finished", exitCode: -15, killed: true, ports: [], durationMs: 1200 }] });
      return;
    }
    case "_yus/kernel/preview":
      if (scenario.kernelBusy || Date.now() < kernelBusyUntil) return fail(id, -32603, "Internal error", { details: "busy" });
      if (!(params.name in KERNEL_PREVIEWS)) return fail(id, -32603, "Internal error", { details: "Unknown variable" });
      return respond(id, KERNEL_PREVIEWS[params.name]);
    default:
      if (id !== undefined) fail(id, -32601, "Method not found");
  }
}

function onMessage(message) {
  const { id, method, params } = message;
  if (method === undefined) {
    const resolve = waiting.get(id);
    if (resolve) {
      waiting.delete(id);
      resolve(message.result ?? message.error);
    }
    return;
  }
  switch (method) {
    case "initialize":
      return respond(id, {
        protocolVersion: scenario.protocolVersion ?? 1,
        // Ticket 28 : capacités du pont de `main` 9937e4ff8 (reprise, liste), comparées par
        // `bench/tools/capture/compare_frames.py`.
        agentCapabilities: {
          loadSession: true,
          promptCapabilities: { image: true, embeddedContext: true },
          mcpCapabilities: { http: true },
          sessionCapabilities: { close: {}, list: {} },
        },
        agentInfo: { name: "fake-agent", version: "0" },
      });
    case "session/new":
      // Ticket 28 : `saved` dans notre `_meta`, comme le pont. Le fichier n'est jamais écrit : une
      // relance repart sur une conversation neuve (pas de `session/load` ici).
      return respond(id, {
        sessionId: SESSION_ID,
        configOptions: config,
        _meta: { "ai.primeintellect.prime-agent": { saved: { sessionId: FILE_ID, path: join(dir ?? process.cwd(), `${FILE_ID}.jsonl`) } } },
      });
    case "session/load":
      return fail(id, -32602, "Invalid params", { details: "The fake agent loads no conversation." });
    // Ticket 48 : `scenario.sessions`, les conversations listées (`sessionId`, `title`, `updatedAt`) ;
    // PR B : `sessionId: "$current"` devient l'id de la conversation ouverte (« current » au panneau).
    case "session/list":
      return respond(id, { sessions: (scenario.sessions ?? []).map((row) => (row.sessionId === "$current" ? { ...row, sessionId: FILE_ID } : row)) });
    case "_yus/sessions/delete":
      return respond(id, {});
    case "session/prompt": {
      promptTurnId += 1;
      eventSequence = 0;
      const text = (params?.prompt ?? []).map((block) => block.text ?? "").join("");
      // Ticket 43 : `rewindTo`, la feuille avant le prompt (`ya_turns.rs`, `publish_prompt_start`) ; opaque.
      // PR 3b : « premier instantané » attend le premier instantané du dossier (`snapshot: "first"`).
      turnStart({ origin: "prompt", rewindTo: `entry-before-${promptTurnId}`, ...(text === "premier instantané" ? { snapshot: "first" } : {}) });
      announce();
      void onPrompt(id, text);
      return;
    }
    case "_yus/session/steer":
      return onSteer(id, params);
    // Ticket 43 : le retour en arrière (`crates/pa-daemon/src/acp/ya_turns/rewind.rs`), accepté hors tour.
    case "_yus/session/rewind":
      return respond(id, {});
    // Ticket 43 (PR 3b) : l'aperçu et la restauration des instantanés
    // (`crates/pa-daemon/src/acp/ya_turns/checkpoints.rs`), de la forme du pont. `scenario.restorePreview`
    // remplace l'aperçu ; avec `path`, le fichier avant le message (`scenario.restoreBefore[path]`).
    // Ticket 48 (PR C2) : `restorePreview` et `restoreBefore` relus à chaque appel, pour qu'un test les
    // change entre deux demandes (fichier changé depuis la fin du tour).
    case "_yus/session/restore_preview": {
      const live = dir && existsSync(join(dir, "scenario.json")) ? JSON.parse(readFileSync(join(dir, "scenario.json"), "utf8")) : scenario;
      if (typeof params?.path === "string") {
        return respond(id, live.restoreBefore?.[params.path] ?? { before: `${params.path} before\n`, binary: false });
      }
      return respond(
        id,
        live.restorePreview ?? {
          available: true,
          files: [
            { status: "M", path: "a.txt" },
            { status: "D", path: "new.txt" },
          ],
          modifiedOutside: ["b.txt"],
          uncovered: [],
        },
      );
    }
    case "_yus/session/restore":
      return respond(id, { restored: params?.files ? ["a.txt", "new.txt"] : [], uncovered: [] });
    case "session/cancel":
      if (cancelled) {
        const resolve = cancelled;
        cancelled = null;
        resolve();
      }
      return;
    case "session/set_config_option": {
      const option = config.find((candidate) => candidate.id === params?.configId);
      if (!option || !option.options.some((choice) => choice.value === params?.value)) {
        return fail(id, -32602, "Invalid params");
      }
      option.currentValue = params.value;
      return respond(id, { configOptions: config });
    }
    case "session/close":
      return respond(id, {});
    default:
      if (RESOURCE_METHODS.has(method) && id !== undefined) return resources(id, method, params);
      if (method.startsWith("_yus/providers/") && method !== "_yus/providers/login_update") return providers(id, method, params);
      if (method.startsWith("_yus/kernel/")) return kernel(id, method, params);
      if (id !== undefined) fail(id, -32601, "Method not found");
  }
}

const input = createInterface({ input: process.stdin });
input.on("line", (line) => {
  if (dir) appendFileSync(join(dir, `received-${process.pid}.jsonl`), line + "\n");
  let message;
  try {
    message = JSON.parse(line);
  } catch {
    return;
  }
  onMessage(message);
});
input.on("close", () => process.exit(0));
process.on("SIGTERM", () => process.exit(0));
