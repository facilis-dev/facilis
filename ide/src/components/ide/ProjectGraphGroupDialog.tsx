// The feature-group modal (D-223): the inspector's inline suggestion list became a button that
// opens this dialog, so the field no longer drops a datalist over the sections below it.
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { t } from "@/i18n";
import type { DomainAssignment } from "@/facilis/graph-surface/domains.ts";
import { ProjectGraphGroupForm } from "./ProjectGraphGroupForm";

export function ProjectGraphGroupDialog({
  open,
  onOpenChange,
  nodeId,
  assignment,
  groups,
  onSetGroup,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  nodeId: string;
  assignment: DomainAssignment;
  groups: readonly string[];
  onSetGroup: (id: string, group: string | null) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md" data-testid="project-graph-group-dialog">
        <DialogHeader>
          <DialogTitle>{t("projectGraph.group.title")}</DialogTitle>
          <DialogDescription>{t("projectGraph.group.dialogHint")}</DialogDescription>
        </DialogHeader>
        <ProjectGraphGroupForm
          nodeId={nodeId}
          group={assignment.group}
          groups={groups}
          overridden={assignment.reason === "override"}
          onSetGroup={onSetGroup}
          onDone={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}
