// Italian form of en-project-graph-external.ts. It may land incrementally; a missing key
// falls back to English (see it.ts).
import type { MessageKey } from "./index";

export const projectGraphExternalIt: Partial<Record<MessageKey, string>> = {
  "projectGraph.node.external": "esterno",
  "projectGraph.edge.pageExternal": "Pagina → esterno",
  "projectGraph.surface.a11y.kind.external": "esterno",
  "projectGraph.surface.lane.external": "Esterni",
  "projectGraph.external.outbound": "chiamata in uscita",
};
