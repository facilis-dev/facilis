import { useState, type FormEvent } from "react";
import { useLocation, useNavigate } from "@facilis.dev/app";
import { toast } from "@facilis.dev/frontend";
import { t } from "@facilis.dev/core/i18n";
import { Alert } from "./ui/alert.tsx";
import { Button } from "./ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "./ui/dialog.tsx";
import { Field } from "./ui/field.tsx";
import { Input } from "./ui/input.tsx";
import { recoverWithPasskey, verifyPasskeyRecovery } from "../lib/passkeys.ts";
import { loginTarget, rememberedEmail, useSession } from "../lib/session.tsx";

export type PasskeyRecoveryDialogProps = {
  open: boolean;
  onOpenChange(open: boolean): void;
  /** The feature answered 404: the caller hides its passkey surface. */
  onDisabled(): void;
};

/**
 * Break-glass recovery from the login page: a recovery code plus the email proves the account,
 * then the platform registers a replacement passkey and the session starts (D-20261206).
 */
export function PasskeyRecoveryDialog({
  open,
  onOpenChange,
  onDisabled,
}: PasskeyRecoveryDialogProps) {
  const { refresh } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState(() => rememberedEmail() ?? "");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  function close(): void {
    setErrorKey(null);
    setRecoveryCode("");
    onOpenChange(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorKey(null);
    setSubmitting(true);
    try {
      const recovery = await recoverWithPasskey(email.trim(), recoveryCode.trim());
      // A dismissed platform dialog and a disabled feature are not failures: stay silent or hide.
      if (recovery.status === "cancelled") return;
      if (recovery.status === "disabled") {
        onDisabled();
        close();
        return;
      }
      if (recovery.status === "error") {
        setErrorKey(recovery.messageKey);
        return;
      }
      const verified = await verifyPasskeyRecovery(recovery.value);
      if (verified.status === "cancelled") return;
      if (verified.status === "disabled") {
        onDisabled();
        close();
        return;
      }
      if (verified.status === "error") {
        setErrorKey(verified.messageKey);
        return;
      }
      await refresh();
      toast.success(t("auth.passkeys.recover_success"));
      close();
      navigate(loginTarget(location.state), { replace: true });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent closeLabel={t("auth.passkeys.close")}>
        <DialogHeader>
          <DialogTitle>{t("auth.passkeys.recover_title")}</DialogTitle>
          <DialogDescription>{t("auth.passkeys.recover_description")}</DialogDescription>
        </DialogHeader>
        {errorKey === null ? null : <Alert variant="destructive">{t(errorKey)}</Alert>}
        <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)}>
          <Field label={t("auth.email")}>
            <Input
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          <Field label={t("auth.passkeys.recover_code")}>
            <Input
              autoComplete="one-time-code"
              required
              value={recoveryCode}
              onChange={(event) => setRecoveryCode(event.target.value)}
            />
          </Field>
          <Button type="submit" disabled={submitting} className="w-full">
            {t("auth.passkeys.recover_submit")}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
