// The in-place lens rail and panel (D-220, #189; state lenses #199). The switcher is
// a vertical icon column on the graph's right edge, one icon per review question, so it no longer
// covers the canvas from the top. While a lens is active its banner (title, description, legend,
// total, answer list, empty state) is a dismissible panel docked on the same edge. Neither toggles
// layout or re-runs the camera: they are view state only.

import type { ComponentType } from "react";
import Activity from "~icons/lucide/activity";
import CircleHelp from "~icons/lucide/circle-question-mark";
import FileCheck2 from "~icons/lucide/file-check-2";
import GitCompare from "~icons/lucide/git-compare";
import KeyRound from "~icons/lucide/key-round";
import Route from "~icons/lucide/route";
import Share2 from "~icons/lucide/share-2";
import ShieldAlert from "~icons/lucide/shield-alert";
import { t } from "@/i18n";
import { useNarrowViewport } from "./use-narrow-viewport";
import { ProjectGraphLensBanner } from "./ProjectGraphLensBanner";
import { ProjectGraphStateBanner } from "./ProjectGraphStateBanner";
import {
  LENS_AVAILABLE,
  type GraphLensAvailability,
} from "@/facilis/graph-surface/lens-lifecycle.ts";
import { GRAPH_LENSES, lensDefinition } from "@/facilis/graph-surface/lenses-registry.ts";
import type { GraphLensId } from "@/facilis/graph-surface/lenses.ts";
import { lensQuestionKey } from "@/facilis/graph-surface/questions.ts";
import { LENS_PICKER_CHORD } from "./graph-lens-commands";
import type { GraphLensView } from "@/facilis/graph-surface/state-facts.ts";

const alwaysAvailable = (): GraphLensAvailability => LENS_AVAILABLE;

/** One glyph per review question, so the rail is scannable without reading the Q codes. */
const LENS_ICONS: Readonly<Record<GraphLensId, ComponentType<{ className?: string }>>> = {
  security: ShieldAlert,
  elevated: KeyRound,
  shared: Share2,
  unknown: CircleHelp,
  runtime: Activity,
  changes: GitCompare,
  reach: Route,
  prerender: FileCheck2,
};

function railButtonClass(active: boolean, unavailable: boolean): string {
  if (unavailable) return "text-muted-foreground/40";
  const state = active
    ? "bg-accent text-accent-foreground ring-1 ring-ring"
    : "text-muted-foreground hover:bg-accent/10 hover:text-foreground";
  return "hover:bg-accent/10 " + state;
}

function ProjectGraphLensRail({
  lens,
  onSelectLens,
  availabilityOf = alwaysAvailable,
}: {
  lens: GraphLensId | null;
  onSelectLens: (lens: GraphLensId) => void;
  availabilityOf?: (lens: GraphLensId) => GraphLensAvailability;
}) {
  return (
    <nav
      data-testid="project-graph-lens-rail"
      aria-label={t("projectGraph.surface.lens.title")}
      className="relative z-10 flex w-12 shrink-0 flex-col items-center gap-0.5 overflow-y-auto border-l bg-panel/95 py-2"
    >
      {GRAPH_LENSES.map((definition) => {
        const active = definition.id === lens;
        // A Q-code alone means nothing: the hover text is the review question the lens answers.
        const title = t(definition.titleKey);
        const availability = availabilityOf(definition.id);
        const reasonKey = availability.available ? null : availability.reasonKey;
        // An unavailable lens says why, in the same translated words the banner would use.
        const reason = reasonKey === null ? null : t(reasonKey);
        const unavailable = reason !== null;
        const hint = (reason ?? t(lensQuestionKey(definition.id))) + " (" + LENS_PICKER_CHORD + ")";
        const Icon = LENS_ICONS[definition.id];
        return (
          <button
            key={definition.id}
            type="button"
            aria-pressed={active}
            aria-label={title + " — " + hint}
            title={hint}
            disabled={unavailable}
            data-testid={"project-graph-lens-" + definition.id}
            data-unavailable={unavailable ? "true" : undefined}
            onClick={() => onSelectLens(definition.id)}
            className={
              "flex size-10 shrink-0 flex-col items-center justify-center gap-0.5 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/50 " +
              railButtonClass(active, unavailable)
            }
          >
            <Icon className="size-4" />
            <span className="text-[8px] leading-none font-medium">{t(definition.shortKey)}</span>
          </button>
        );
      })}
    </nav>
  );
}

export function ProjectGraphLensBar({
  lens,
  view,
  nodeLabel,
  onSelectLens,
  onClose,
  onActivate,
  drawerOpen = false,
  availabilityOf = alwaysAvailable,
}: {
  lens: GraphLensId | null;
  view: GraphLensView | null;
  nodeLabel: (id: string) => string | null;
  onSelectLens: (lens: GraphLensId) => void;
  onClose: () => void;
  onActivate: (nodeId: string) => void;
  /** The inspector uses the same edge: while it is open the panel steps aside, the rail stays. */
  drawerOpen?: boolean;
  availabilityOf?: (lens: GraphLensId) => GraphLensAvailability;
}) {
  const definition = lens === null ? null : lensDefinition(lens);
  // The narrow surface has no room for a docked 320px panel: the same banner becomes a sheet
  // above the bottom edge, while the rail stays visible on the right.
  const sheet = useNarrowViewport();
  return (
    <>
      <ProjectGraphLensRail
        lens={lens}
        onSelectLens={onSelectLens}
        availabilityOf={availabilityOf}
      />
      {!drawerOpen && definition !== null && view !== null && (
        <div
          data-testid="project-graph-lens-bar"
          className={
            "pointer-events-none absolute z-10 flex flex-col overflow-y-auto " +
            (sheet
              ? "right-14 bottom-2 left-2 max-h-[60%]"
              : "top-2 right-14 max-h-[calc(100%-1rem)] w-80 max-w-[calc(100%-4rem)]")
          }
        >
          {view.kind === "diagnostics" ? (
            <ProjectGraphLensBanner
              definition={definition}
              summary={view.summary}
              nodeLabel={nodeLabel}
              onClose={onClose}
              onActivate={onActivate}
            />
          ) : (
            <ProjectGraphStateBanner
              definition={definition}
              state={view.state}
              nodeLabel={nodeLabel}
              onClose={onClose}
              onActivate={onActivate}
            />
          )}
        </div>
      )}
    </>
  );
}
