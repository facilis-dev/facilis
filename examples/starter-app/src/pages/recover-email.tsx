import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { t } from "@facilis.dev/core/i18n";
import { Alert } from "../components/ui/alert.tsx";
import { AuthShell } from "../components/ui/auth-shell.tsx";
import { Button } from "../components/ui/button.tsx";
import { Field } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import {
  fetchPasskeyConfig,
  requestRecoveryEmail,
  startEmailRecovery,
} from "../lib/passkeys-recovery.ts";
import { verifyPasskeyRecovery, type PasskeyResult } from "../lib/passkeys.ts";
import { useSession } from "../lib/session.tsx";

/**
 * The landing page of the emailed recovery link (D-20261207): with `?token=...` it registers a
 * replacement passkey; without it, it requests a new link. It is public by design, so the token
 * is the only credential it needs and the passkey prompt happens before any session exists.
 */

function resultErrorKey(result: PasskeyResult<unknown>): string | null {
  if (result.status === "error") return result.messageKey;
  if (result.status === "disabled") return "auth.passkeys.email_unavailable";
  return null;
}

export function RecoverEmailPage() {
  const [params] = useSearchParams();
  const token = params.get("token");
  const navigate = useNavigate();
  const { refresh } = useSession();
  const [emailRecovery, setEmailRecovery] = useState<boolean | null>(null);
  const [email, setEmail] = useState("");
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [devLink, setDevLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    void fetchPasskeyConfig().then((result) => {
      if (!active) return;
      setEmailRecovery(result.status === "ok" ? result.value.emailRecovery : false);
    });
    return () => {
      active = false;
    };
  }, []);

  async function handleRequest(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorKey(null);
    setBusy(true);
    const result = await requestRecoveryEmail(email);
    setBusy(false);
    const error = resultErrorKey(result);
    if (error !== null) {
      setErrorKey(error);
      return;
    }
    if (result.status !== "ok") return;
    setSent(true);
    setDevLink(result.value.devLink ?? null);
  }

  async function handleRegister() {
    if (token === null) return;
    setErrorKey(null);
    setBusy(true);
    const registration = await startEmailRecovery(token);
    if (registration.status !== "ok") {
      setErrorKey(resultErrorKey(registration));
      setBusy(false);
      return;
    }
    const verified = await verifyPasskeyRecovery(registration.value);
    if (verified.status !== "ok") {
      setErrorKey(resultErrorKey(verified));
      setBusy(false);
      return;
    }
    await refresh();
    navigate("/", { replace: true });
  }

  const footer = (
    <Link className="font-medium text-primary hover:underline" to="/login">
      {t("auth.passkeys.email_back")}
    </Link>
  );
  const errorAlert = errorKey === null ? null : <Alert variant="destructive">{t(errorKey)}</Alert>;

  if (emailRecovery === null) {
    return (
      <AuthShell
        title={t("auth.passkeys.email_title")}
        subtitle={t("auth.passkeys.email_description")}
        footer={footer}
      >
        <div className="h-8" />
      </AuthShell>
    );
  }

  if (!emailRecovery) {
    return (
      <AuthShell
        title={t("auth.passkeys.email_title")}
        subtitle={t("auth.passkeys.email_unavailable")}
        footer={footer}
      >
        <div className="h-8" />
      </AuthShell>
    );
  }

  if (token !== null) {
    return (
      <AuthShell
        title={t("auth.passkeys.email_register_title")}
        subtitle={t("auth.passkeys.email_register_description")}
        footer={footer}
      >
        <div className="flex flex-col gap-4">
          {errorAlert}
          <Button
            type="button"
            disabled={busy}
            className="w-full"
            onClick={() => void handleRegister()}
          >
            {t("auth.passkeys.email_register")}
          </Button>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title={t("auth.passkeys.email_title")}
      subtitle={t("auth.passkeys.email_description")}
      footer={footer}
    >
      <div className="flex flex-col gap-4">
        {errorAlert}
        {sent ? <Alert>{t("auth.passkeys.email_sent")}</Alert> : null}
        {devLink === null ? null : (
          <a className="text-sm font-medium text-primary hover:underline" href={devLink}>
            {t("auth.passkeys.email_dev_link")}
          </a>
        )}
        <form className="flex flex-col gap-4" onSubmit={(event) => void handleRequest(event)}>
          <Field label={t("auth.passkeys.email_label")}>
            <Input
              type="email"
              autoComplete="email"
              autoFocus
              required
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </Field>
          <Button type="submit" disabled={busy} className="w-full">
            {t("auth.passkeys.email_submit")}
          </Button>
        </form>
      </div>
    </AuthShell>
  );
}
