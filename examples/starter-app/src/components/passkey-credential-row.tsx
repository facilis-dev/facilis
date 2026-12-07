import { t } from "@facilis.dev/core/i18n";
import { Button } from "./ui/button.tsx";
import { Input } from "./ui/input.tsx";
import type { PasskeyCredential } from "../lib/passkeys.ts";

export type PasskeyCredentialRowProps = {
  credential: PasskeyCredential;
  editing: boolean;
  deleting: boolean;
  busy: boolean;
  editLabel: string;
  dateFormatter: Intl.DateTimeFormat;
  onEditStart(): void;
  onEditLabelChange(label: string): void;
  onSave(): void;
  onEditCancel(): void;
  onDeleteStart(): void;
  onDeleteConfirm(): void;
  onDeleteCancel(): void;
};

function formatDate(value: string, formatter: Intl.DateTimeFormat): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "" : formatter.format(date);
}

/** One credential: name and dates, with inline rename and a two-step delete confirmation. */
export function PasskeyCredentialRow({
  credential,
  editing,
  deleting,
  busy,
  editLabel,
  dateFormatter,
  onEditStart,
  onEditLabelChange,
  onSave,
  onEditCancel,
  onDeleteStart,
  onDeleteConfirm,
  onDeleteCancel,
}: PasskeyCredentialRowProps) {
  return (
    <li className="flex flex-col gap-2 rounded-lg border border-border p-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex flex-col gap-1">
        {editing ? (
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label={t("auth.passkeys.rename_label")}
              className="h-8 w-48"
              value={editLabel}
              onChange={(event) => onEditLabelChange(event.target.value)}
            />
            <Button size="sm" disabled={busy} onClick={onSave}>
              {t("auth.passkeys.save")}
            </Button>
            <Button size="sm" variant="ghost" onClick={onEditCancel}>
              {t("auth.passkeys.cancel")}
            </Button>
          </div>
        ) : (
          <span className="text-sm font-medium">
            {credential.label ?? t("auth.passkeys.unnamed")}
          </span>
        )}
        <span className="text-xs text-muted-foreground">
          {t("auth.passkeys.created")} {formatDate(credential.createdAt, dateFormatter)} ·{" "}
          {t("auth.passkeys.last_used")}{" "}
          {credential.lastUsedAt === null
            ? t("auth.passkeys.never_used")
            : formatDate(credential.lastUsedAt, dateFormatter)}
        </span>
      </div>
      {editing ? null : deleting ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-destructive">{t("auth.passkeys.delete_confirm")}</span>
          <Button size="sm" variant="destructive" disabled={busy} onClick={onDeleteConfirm}>
            {t("auth.passkeys.delete")}
          </Button>
          <Button size="sm" variant="ghost" onClick={onDeleteCancel}>
            {t("auth.passkeys.cancel")}
          </Button>
        </div>
      ) : (
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={onEditStart}>
            {t("auth.passkeys.rename")}
          </Button>
          <Button size="sm" variant="destructive" onClick={onDeleteStart}>
            {t("auth.passkeys.delete")}
          </Button>
        </div>
      )}
    </li>
  );
}
