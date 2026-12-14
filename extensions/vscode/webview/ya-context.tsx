// yusAgent (YA-10, ticket 48, PR D, §20) : à droite de la ligne sous la saisie, le contexte de la dernière
// requête au modèle (barre, « 37% · 370k/1M ») et la part de son entrée lue du cache (« Cache 99% »),
// comme la maquette. Les chiffres sont ceux du fournisseur (`_yus/usage`) ; rien avant la première requête,
// pas de « Cache » pour un fournisseur qui ne le renvoie jamais (liste du pont, Q-D4).
import type { RequestUsage } from "../src/protocol";
import { cachePercent, cacheTip, contextLine, contextText, contextTip } from "../src/ya/usage";

export function ContextLine({ last }: { last: RequestUsage }) {
  const line = contextLine(last);
  return (
    <>
      <span className="ya-context" title={contextTip(line)}>
        {line.share !== undefined && (
          <span className="ya-context-bar" aria-hidden="true">
            <span style={{ width: `${line.share * 100}%` }} />
          </span>
        )}
        <span className="ya-context-text">{contextText(line)}</span>
      </span>
      {line.cache !== undefined && (
        <span className="ya-cache" title={cacheTip(last)}>
          Cache {cachePercent(line.cache)}
        </span>
      )}
    </>
  );
}
