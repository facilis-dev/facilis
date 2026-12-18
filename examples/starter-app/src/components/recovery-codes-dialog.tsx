import { useEffect, useState } from "react";
import { requestClientCapability } from "@facilis.dev/core/client";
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

export type RecoveryCodesDialogProps = {
  open: boolean;
  codes: readonly string[];
  onClose(): void;
  /** Catalogue key for the heading; the two factors word it differently. */
  titleKey?: string;
  descriptionKey?: string;
};

/**
 * Shows the recovery codes exactly once. There is no close button and Escape/backdrop are
 * ignored until the user confirms they stored them: the server only ever returns them here.
 */
export function RecoveryCodesDialog({
  open,
  codes,
  onClose,
  titleKey = "auth.passkeys.recovery_codes_title",
  descriptionKey = "auth.passkeys.recovery_codes_description",
}: RecoveryCodesDialogProps) {
  const [copied, setCopied] = useState(false);
  const [confirmed, setConfirmed] = useState(false);

  useEffect(() => {
    if (!open) return;
    setCopied(false);
    setConfirmed(false);
  }, [open]);

  async function copyCodes(): Promise<void> {
    try {
      const result = await requestClientCapability("clipboard-write", {
        reason: "Copy a recovery code or TOTP secret from the account settings",
        request: () => navigator.clipboard.writeText(codes.join("\n")),
      });
      setCopied(result.outcome === "granted");
    } catch {
      // The codes stay readable in the dialog; a denied clipboard is not an error worth a toast.
      setCopied(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && confirmed) onClose();
      }}
    >
      <DialogContent showCloseButton={false} closeLabel={t("auth.passkeys.close")}>
        <DialogHeader>
          <DialogTitle>{t(titleKey)}</DialogTitle>
          <DialogDescription>{t(descriptionKey)}</DialogDescription>
        </DialogHeader>
        <ul className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-muted/50 p-3 font-mono text-sm">
          {codes.map((code) => (
            <li key={code} className="select-all">
              {code}
            </li>
          ))}
        </ul>
        <Alert variant="destructive">{t("auth.passkeys.recovery_codes_warning")}</Alert>
        <div className="flex flex-col gap-3">
          <Button type="button" variant="outline" onClick={() => void copyCodes()}>
            {copied
              ? t("auth.passkeys.recovery_codes_copied")
              : t("auth.passkeys.recovery_codes_copy")}
          </Button>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              className="size-4 accent-primary"
              checked={confirmed}
              onChange={(event) => setConfirmed(event.target.checked)}
            />
            {t("auth.passkeys.recovery_codes_confirm")}
          </label>
        </div>
        <DialogFooter>
          <Button type="button" disabled={!confirmed} onClick={onClose}>
            {t("auth.passkeys.recovery_codes_done")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
