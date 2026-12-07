import { useState, type FormEvent } from "react";
import { t } from "@facilis.dev/core/i18n";
import { Alert } from "./ui/alert.tsx";
import { Button } from "./ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.tsx";
import { Field } from "./ui/field.tsx";
import { Input } from "./ui/input.tsx";
import { disablePasskeyOnly, enablePasskeyOnly } from "../lib/passkeys.ts";

export type PasskeyOnlyDialogProps = {
  mode: "enable" | "disable";
  /** The session says whether the account can prove itself with a password. */
  hasPassword: boolean;
  onOpenChange(open: boolean): void;
  /** Enabling succeeded: the caller shows the one-time recovery codes. */
  onEnabled(recoveryCodes: string[]): void;
  onDisabled(): void;
};

/**
 * Confirmation for the passkey-only switch. Turning it on returns the recovery codes, which the
 * caller must show once; turning it off needs the password or, for a passwordless account, one
 * recovery code (D-20261206).
 */
export function PasskeyOnlyDialog({
  mode,
  hasPassword,
  onOpenChange,
  onEnabled,
  onDisabled,
}: PasskeyOnlyDialogProps) {
  const [password, setPassword] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const enabling = mode === "enable";

  function description(): string {
    if (!hasPassword) {
      return enabling
        ? t("auth.passkeys.only_enable_confirm")
        : t("auth.passkeys.only_recovery_prompt");
    }
    return t("auth.passkeys.only_password_prompt");
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorKey(null);
    setSubmitting(true);
    try {
      if (enabling) {
        const result = await enablePasskeyOnly(hasPassword ? password : undefined);
        if (result.status === "error") {
          setErrorKey(result.messageKey);
          return;
        }
        // Disabled means the feature vanished under us: the section hides itself, close quietly.
        if (result.status !== "ok") {
          onOpenChange(false);
          return;
        }
        onEnabled(result.value);
        return;
      }
      const result = await disablePasskeyOnly(hasPassword ? { password } : { recoveryCode });
      if (result.status === "error") {
        setErrorKey(result.messageKey);
        return;
      }
      if (result.status !== "ok") {
        onOpenChange(false);
        return;
      }
      onDisabled();
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open onOpenChange={(next) => (next ? undefined : onOpenChange(false))}>
      <DialogContent closeLabel={t("auth.passkeys.close")}>
        <DialogHeader>
          <DialogTitle>
            {enabling ? t("auth.passkeys.only_enable") : t("auth.passkeys.only_disable")}
          </DialogTitle>
          <DialogDescription>{description()}</DialogDescription>
        </DialogHeader>
        {errorKey === null ? null : <Alert variant="destructive">{t(errorKey)}</Alert>}
        <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)}>
          {enabling && !hasPassword ? null : hasPassword ? (
            <Field label={t("auth.password")}>
              <Input
                type="password"
                autoComplete="current-password"
                autoFocus
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
          ) : (
            <Field label={t("auth.passkeys.recover_code")}>
              <Input
                autoComplete="one-time-code"
                autoFocus
                required
                value={recoveryCode}
                onChange={(event) => setRecoveryCode(event.target.value)}
              />
            </Field>
          )}
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              {t("auth.passkeys.cancel")}
            </Button>
            <Button type="submit" disabled={submitting}>
              {t("auth.passkeys.only_confirm")}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
