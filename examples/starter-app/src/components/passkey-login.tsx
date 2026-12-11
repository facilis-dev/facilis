import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { t } from "@facilis.dev/core/i18n";
import { Button } from "./ui/button.tsx";
import { PasskeyRecoveryDialog } from "./passkey-recovery-dialog.tsx";
import { isPasskeySupported, loginWithPasskey } from "../lib/passkeys.ts";
import { loginTarget, useSession } from "../lib/session.tsx";

export type PasskeyLoginOptionsProps = {
  /** The password form is submitting: the alternative stays out of the way. */
  disabled: boolean;
  /** Hands a catalogue key to the page's existing Alert; null clears it. */
  onError(key: string | null): void;
};

/**
 * The passkey alternative to the password form: hidden until the browser proves it can use a
 * platform authenticator, and hidden again if the server answers 404 (feature disabled).
 */
export function PasskeyLoginOptions({ disabled, onError }: PasskeyLoginOptionsProps) {
  const { refresh } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [supported, setSupported] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [recoveryOpen, setRecoveryOpen] = useState(false);

  useEffect(() => {
    let active = true;
    void isPasskeySupported().then((value) => {
      if (active) setSupported(value);
    });
    return () => {
      active = false;
    };
  }, []);

  function hide(): void {
    setSupported(false);
    setRecoveryOpen(false);
    onError(null);
  }

  async function handleLogin(): Promise<void> {
    onError(null);
    setSubmitting(true);
    try {
      const result = await loginWithPasskey();
      // Cancellation is the user's choice: no toast, no message, nothing to retry.
      if (result.status === "cancelled") return;
      if (result.status === "disabled") {
        hide();
        return;
      }
      if (result.status === "error") {
        onError(result.messageKey);
        return;
      }
      await refresh();
      navigate(loginTarget(location.state), { replace: true });
    } finally {
      setSubmitting(false);
    }
  }

  if (!supported) return null;

  return (
    <div className="flex flex-col gap-3 border-t border-border pt-4">
      <Button
        type="button"
        variant="outline"
        className="w-full"
        disabled={disabled || submitting}
        onClick={() => void handleLogin()}
      >
        {t("auth.passkeys.login")}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="text-muted-foreground"
        onClick={() => setRecoveryOpen(true)}
      >
        {t("auth.passkeys.recover_link")}
      </Button>
      <PasskeyRecoveryDialog open={recoveryOpen} onOpenChange={setRecoveryOpen} onDisabled={hide} />
    </div>
  );
}
