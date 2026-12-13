import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "@facilis.dev/frontend";
import { t } from "@facilis.dev/core/i18n";
import { Alert } from "./ui/alert.tsx";
import { Button } from "./ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card.tsx";
import { Field } from "./ui/field.tsx";
import { Input } from "./ui/input.tsx";
import { PasskeyCredentialRow } from "./passkey-credential-row.tsx";
import { PasskeyOnlyDialog } from "./passkey-only-dialog.tsx";
import { RecoveryCodesDialog } from "./recovery-codes-dialog.tsx";
import {
  deletePasskey,
  listPasskeys,
  registerPasskey,
  renamePasskey,
  type PasskeyCredential,
  type PasskeyResult,
} from "../lib/passkeys.ts";
import { useLocale } from "../lib/i18n.tsx";
import { useSession } from "../lib/session.tsx";

/**
 * The account's passkey surface: registered credentials, the passkey-only switch and the
 * one-time recovery codes. It renders nothing when the framework feature answers 404.
 */
export function PasskeySettings() {
  const { session, refresh } = useSession();
  const { locale } = useLocale();
  const [visible, setVisible] = useState(true);
  const [loading, setLoading] = useState(true);
  const [credentials, setCredentials] = useState<readonly PasskeyCredential[]>([]);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [newLabel, setNewLabel] = useState("");
  const [busy, setBusy] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [onlyMode, setOnlyMode] = useState<"enable" | "disable" | null>(null);
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);

  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }),
    [locale],
  );
  const passkeyOnly = session?.passkeyOnly === true;
  const hasPassword = session?.hasPassword ?? true;
  const passkeyPolicy = session?.passkeyPolicy ?? "off";

  useEffect(() => {
    let active = true;
    void listPasskeys().then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.status === "ok") setCredentials(result.value);
      if (result.status === "disabled") setVisible(false);
      if (result.status === "error") setErrorKey(result.messageKey);
    });
    return () => {
      active = false;
    };
  }, []);

  /** Shared exit for every mutation: hide when disabled, stop when cancelled or failed. */
  function settle(result: PasskeyResult<unknown>): boolean {
    if (result.status === "disabled") {
      setVisible(false);
      return true;
    }
    if (result.status === "error") {
      setErrorKey(result.messageKey);
      return true;
    }
    return result.status === "cancelled";
  }

  async function addPasskey(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorKey(null);
    setBusy(true);
    try {
      const result = await registerPasskey(newLabel.trim() || undefined);
      if (settle(result) || result.status !== "ok") return;
      setCredentials((current) => [...current, result.value]);
      setNewLabel("");
      toast.success(t("auth.passkeys.added"));
    } finally {
      setBusy(false);
    }
  }

  async function saveRename(id: string): Promise<void> {
    const label = editLabel.trim();
    setEditingId(null);
    if (label.length === 0) return;
    setErrorKey(null);
    setBusy(true);
    try {
      const result = await renamePasskey(id, label);
      if (settle(result) || result.status !== "ok") return;
      const renamed = result.value;
      setCredentials((current) => current.map((item) => (item.id === id ? renamed : item)));
    } finally {
      setBusy(false);
    }
  }

  async function removePasskey(id: string): Promise<void> {
    setErrorKey(null);
    setBusy(true);
    try {
      const result = await deletePasskey(id);
      if (settle(result)) return;
      setCredentials((current) => current.filter((item) => item.id !== id));
      setDeletingId(null);
      toast.success(t("auth.passkeys.deleted"));
    } finally {
      setBusy(false);
    }
  }

  function togglePasskeyOnly(): void {
    setErrorKey(null);
    if (passkeyOnly) {
      setOnlyMode("disable");
      return;
    }
    if (credentials.length === 0) {
      setErrorKey("auth.passkeys.only_requires_passkey");
      return;
    }
    setOnlyMode("enable");
  }

  if (loading || !visible) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("auth.passkeys.section_title")}</CardTitle>
        <CardDescription>{t("auth.passkeys.section_description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {errorKey === null ? null : <Alert variant="destructive">{t(errorKey)}</Alert>}
        <p className="text-xs text-muted-foreground">{t("auth.passkeys.preview_notice")}</p>

        {credentials.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("auth.passkeys.empty")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {credentials.map((credential) => (
              <PasskeyCredentialRow
                key={credential.id}
                credential={credential}
                editing={editingId === credential.id}
                deleting={deletingId === credential.id}
                busy={busy}
                editLabel={editLabel}
                dateFormatter={dateFormatter}
                onEditStart={() => {
                  setEditingId(credential.id);
                  setEditLabel(credential.label ?? "");
                }}
                onEditLabelChange={setEditLabel}
                onSave={() => void saveRename(credential.id)}
                onEditCancel={() => setEditingId(null)}
                onDeleteStart={() => setDeletingId(credential.id)}
                onDeleteConfirm={() => void removePasskey(credential.id)}
                onDeleteCancel={() => setDeletingId(null)}
              />
            ))}
          </ul>
        )}

        <form
          className="flex flex-col gap-3 sm:flex-row sm:items-end"
          onSubmit={(event) => void addPasskey(event)}
        >
          <Field label={t("auth.passkeys.add_label")} className="flex-1">
            <Input
              placeholder={t("auth.passkeys.add_placeholder")}
              maxLength={64}
              value={newLabel}
              onChange={(event) => setNewLabel(event.target.value)}
            />
          </Field>
          <Button type="submit" disabled={busy}>
            {t("auth.passkeys.add")}
          </Button>
        </form>

        <div className="flex flex-col gap-2 border-t border-border pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">{t("auth.passkeys.only_title")}</span>
              <span className="text-xs text-muted-foreground">
                {passkeyOnly ? t("auth.passkeys.only_on") : t("auth.passkeys.only_off")}
              </span>
            </div>
            <Button size="sm" variant="outline" disabled={busy} onClick={togglePasskeyOnly}>
              {passkeyOnly ? t("auth.passkeys.only_disable") : t("auth.passkeys.only_enable")}
            </Button>
          </div>
          {passkeyOnly || credentials.length > 0 ? null : (
            <p className="text-xs text-muted-foreground">
              {t("auth.passkeys.only_requires_passkey")}
            </p>
          )}
          {passkeyPolicy === "off" ? null : (
            <p className="text-xs text-muted-foreground">
              {t(
                passkeyPolicy === "all"
                  ? "auth.passkeys.policy_all"
                  : "auth.passkeys.policy_enrolled",
              )}
            </p>
          )}
        </div>
      </CardContent>

      {onlyMode === null ? null : (
        <PasskeyOnlyDialog
          mode={onlyMode}
          hasPassword={hasPassword}
          onOpenChange={(open) => {
            if (!open) setOnlyMode(null);
          }}
          onEnabled={(codes) => {
            setOnlyMode(null);
            setRecoveryCodes(codes);
            void refresh();
          }}
          onDisabled={() => {
            setOnlyMode(null);
            void refresh();
          }}
        />
      )}
      {recoveryCodes === null ? null : (
        <RecoveryCodesDialog open codes={recoveryCodes} onClose={() => setRecoveryCodes(null)} />
      )}
    </Card>
  );
}
