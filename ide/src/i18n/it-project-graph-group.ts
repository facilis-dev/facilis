// Italian form of en-project-graph-group.ts (see it.ts). A missing key falls back to English.
import type { MessageKey } from "./index";

export const projectGraphGroupIt: Partial<Record<MessageKey, string>> = {
  "projectGraph.group.title": "Gruppo funzionale",
  "projectGraph.group.label": "Nome del gruppo",
  "projectGraph.group.placeholder": "es. auth",
  "projectGraph.group.apply": "Applica",
  "projectGraph.group.reset": "Automatico",
  "projectGraph.group.change": "Cambia gruppo",
  "projectGraph.group.dialogHint":
    "Scegli un gruppo esistente o digita un nuovo nome. La mappa e le risposte sul gruppo si aggiornano subito.",
  "projectGraph.group.dialogExisting": "Gruppi esistenti",
  "projectGraph.group.hint":
    "Fissa questo nodo a un gruppo oppure svuota il campo per lasciare decidere la regola.",
  "projectGraph.group.reason.override": "Impostato manualmente.",
  "projectGraph.group.reason.routePath": "Dal percorso della rotta.",
  "projectGraph.group.reason.routeFile": "Dalla posizione del file della rotta.",
  "projectGraph.group.reason.pageCalls": "Dalle rotte chiamate da questa pagina.",
  "projectGraph.group.reason.pageDirectory": "Dalla cartella della pagina sotto src/pages.",
  "projectGraph.group.reason.pagePath": "Dal percorso della pagina.",
  "projectGraph.group.reason.reference": "Dalle pagine e rotte che lo referenziano.",
  "projectGraph.group.reason.framework":
    "Tabella di framework, tenuta separata per impostazione predefinita.",
  "projectGraph.group.reason.core": "Nessuna regola automatica corrisponde.",
};
