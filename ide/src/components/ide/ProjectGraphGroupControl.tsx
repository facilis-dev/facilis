// The inspector's feature-group control (issue #194 follow-up): show the current group and
// the rule that chose it, then let the user pin the node to another group through a modal. The
// override is saved in .facilis/graph/groups/<key>.json as team state; the modal's automatic
// reset restores the rule. The control is deliberately the last section: it is a rare correction,
// not the first thing the inspector asks the reader to look at.

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { t, type MessageKey } from "@/i18n";
import type { DomainAssignment, DomainReason } from "@/facilis/graph-surface/domains.ts";
import { ProjectGraphGroupDialog } from "./ProjectGraphGroupDialog";

const REASON_KEYS: Readonly<Record<DomainReason, MessageKey>> = {
  override: "projectGraph.group.reason.override",
  "route-path": "projectGraph.group.reason.routePath",
  "route-file": "projectGraph.group.reason.routeFile",
  "page-calls": "projectGraph.group.reason.pageCalls",
  "page-directory": "projectGraph.group.reason.pageDirectory",
  "page-path": "projectGraph.group.reason.pagePath",
  reference: "projectGraph.group.reason.reference",
  framework: "projectGraph.group.reason.framework",
  core: "projectGraph.group.reason.core",
};

export function ProjectGraphGroupControl({
  nodeId,
  assignment,
  groups,
  onSetGroup,
}: {
  nodeId: string;
  assignment: DomainAssignment;
  /** Existing group names, offered as chips; a new name is valid too. */
  groups: readonly string[];
  onSetGroup: (id: string, group: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <section
      data-testid="project-graph-group-control"
      className="rounded-md border bg-card p-2 text-[11px]"
    >
      <div className="flex items-center gap-2">
        <span className="font-semibold tracking-wide text-muted-foreground uppercase">
          {t("projectGraph.group.title")}
        </span>
        <span className="ml-auto rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]">
          {assignment.group}
        </span>
      </div>
      <p className="mt-1 text-[10px] text-muted-foreground">{t(REASON_KEYS[assignment.reason])}</p>
      {assignment.evidence !== null && (
        <p
          className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground"
          title={assignment.evidence}
        >
          {assignment.evidence}
        </p>
      )}
      <Button
        variant="outline"
        size="xs"
        className="mt-1.5"
        data-testid="project-graph-group-change"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        {t("projectGraph.group.change")}
      </Button>
      <ProjectGraphGroupDialog
        open={open}
        onOpenChange={setOpen}
        nodeId={nodeId}
        assignment={assignment}
        groups={groups}
        onSetGroup={onSetGroup}
      />
    </section>
  );
}
