// The feature-group editor form (D-223): a plain form so the modal shell stays a thin dialog
// and the fields can be rendered in a test without a DOM. The form never talks to the graph:
// the caller owns the node id and the layout write.
import { useEffect, useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { t } from "@/i18n";

export interface ProjectGraphGroupFormProps {
  nodeId: string;
  group: string;
  /** Existing group names offered as chips; a new name is valid too. */
  groups: readonly string[];
  /** The automatic reset is offered only when the node is actually pinned. */
  overridden: boolean;
  onSetGroup: (id: string, group: string | null) => void;
  onDone: () => void;
}

export function ProjectGraphGroupForm({
  nodeId,
  group,
  groups,
  overridden,
  onSetGroup,
  onDone,
}: ProjectGraphGroupFormProps) {
  const inputId = useId();
  const [draft, setDraft] = useState(group);
  useEffect(() => {
    setDraft(group);
  }, [group, nodeId]);

  const apply = () => {
    const next = draft.trim();
    onSetGroup(nodeId, next.length === 0 ? null : next);
    onDone();
  };
  const reset = () => {
    onSetGroup(nodeId, null);
    onDone();
  };
  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    apply();
  };

  return (
    <form data-testid="project-graph-group-form" className="space-y-3" onSubmit={submit}>
      <div className="space-y-1">
        <label htmlFor={inputId} className="text-[11px] font-medium text-foreground">
          {t("projectGraph.group.label")}
        </label>
        <input
          id={inputId}
          autoFocus
          value={draft}
          placeholder={t("projectGraph.group.placeholder")}
          onChange={(event) => setDraft(event.target.value)}
          className="h-8 w-full rounded border bg-background px-2 text-xs outline-none placeholder:text-muted-foreground focus:ring-1 focus:ring-ring"
        />
      </div>
      {groups.length > 0 && (
        <div className="space-y-1">
          <p className="text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
            {t("projectGraph.group.dialogExisting")}
          </p>
          <div className="flex flex-wrap gap-1">
            {groups.map((name) => (
              <button
                key={name}
                type="button"
                aria-pressed={name === draft}
                onClick={() => setDraft(name)}
                className={
                  "rounded border px-2 py-0.5 text-[11px] " +
                  (name === draft
                    ? "border-primary bg-primary/10 text-foreground"
                    : "text-muted-foreground hover:bg-accent/10 hover:text-foreground")
                }
              >
                {name}
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="text-[10px] leading-snug text-muted-foreground">
        {t("projectGraph.group.hint")}
      </p>
      <div className="-mx-4 -mb-4 flex flex-col-reverse gap-2 rounded-b-xl border-t bg-muted/50 p-4 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" disabled={!overridden} onClick={reset}>
          {t("projectGraph.group.reset")}
        </Button>
        <Button type="submit">{t("projectGraph.group.apply")}</Button>
      </div>
    </form>
  );
}
