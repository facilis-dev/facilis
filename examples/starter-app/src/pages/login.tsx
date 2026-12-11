import { useEffect, useState, type FormEvent } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { t } from "@facilis.dev/core/i18n";
import { Alert } from "../components/ui/alert.tsx";
import { AuthShell } from "../components/ui/auth-shell.tsx";
import { Button } from "../components/ui/button.tsx";
import { Field } from "../components/ui/field.tsx";
import { Input } from "../components/ui/input.tsx";
import { PasskeyLoginOptions } from "../components/passkey-login.tsx";
import { api, errorMessageKey } from "../lib/api.ts";
import { fetchPasskeyConfig, type PasskeyPublicConfig } from "../lib/passkeys-recovery.ts";
import {
  isTotpChallenge,
  normalizeTotpCodeInput,
  recoverTotpLogin,
  verifyTotpLogin,
} from "../lib/totp.ts";
import { loginTarget, rememberEmail, useSession } from "../lib/session.tsx";

/**
 * Password sign-in with the optional TOTP step (D-20261211). The server answers a challenge
 * instead of a session when the account has a confirmed credential (or the policy requires
 * one); the page then asks for the six-digit code or a single-use recovery code and lands the
 * user exactly where a password login does. A passkey login is a separate button and is never
 * challenged.
 */
export function LoginPage() {
  const { refresh } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [passkey, setPasskey] = useState<PasskeyPublicConfig | null>(null);
  // True once the server asked for the second factor; the challenge cookie is HttpOnly.
  const [mfa, setMfa] = useState(false);
  const [code, setCode] = useState("");
  const [recovery, setRecovery] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [mfaErrorKey, setMfaErrorKey] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void fetchPasskeyConfig().then((result) => {
      if (active && result.status === "ok") setPasskey(result.value);
    });
    return () => {
      active = false;
    };
  }, []);

  /** Every successful path ends here: the session cookie is what the app reads next. */
  async function completeLogin(): Promise<void> {
    rememberEmail(email);
    await refresh();
    navigate(loginTarget(location.state), { replace: true });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorKey(null);
    setSubmitting(true);
    try {
      const response = await api<unknown>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      if (isTotpChallenge(response)) {
        // No session was issued: the password proved the first factor, the code the second.
        setMfa(true);
        setPassword("");
        setCode("");
        setRecovery(false);
        return;
      }
      await completeLogin();
    } catch (error) {
      setErrorKey(errorMessageKey(error));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMfaErrorKey(null);
    setVerifying(true);
    try {
      const result = recovery ? await recoverTotpLogin(code) : await verifyTotpLogin(code);
      if (result.status !== "ok") {
        setMfaErrorKey(
          result.status === "error" ? result.messageKey : "auth.totp.errors.verification_failed",
        );
        return;
      }
      await completeLogin();
    } finally {
      setVerifying(false);
    }
  }

  return (
    <AuthShell
      title={mfa ? t("auth.totp.login_title") : t("auth.login.title")}
      subtitle={mfa ? t("auth.totp.login_description") : t("auth.login.subtitle")}
      footer={
        <>
          {t("auth.login.footer")}{" "}
          <Link className="font-medium text-primary hover:underline" to="/register">
            {t("auth.login.to_register")}
          </Link>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {errorKey === null ? null : <Alert variant="destructive">{t(errorKey)}</Alert>}
        {mfa ? (
          <form className="flex flex-col gap-4" onSubmit={(event) => void handleVerify(event)}>
            {mfaErrorKey === null ? null : <Alert variant="destructive">{t(mfaErrorKey)}</Alert>}
            <Field label={t(recovery ? "auth.totp.recovery_label" : "auth.totp.login_code_label")}>
              <Input
                autoFocus
                autoComplete="one-time-code"
                inputMode={recovery ? "text" : "numeric"}
                maxLength={recovery ? 64 : 6}
                required
                value={code}
                onChange={(event) =>
                  setCode(
                    recovery
                      ? event.target.value.toUpperCase()
                      : normalizeTotpCodeInput(event.target.value),
                  )
                }
              />
            </Field>
            <Button type="submit" disabled={verifying || code.length === 0} className="w-full">
              {recovery ? t("auth.totp.recovery_submit") : t("auth.totp.login_verify")}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setRecovery(!recovery);
                setCode("");
                setMfaErrorKey(null);
              }}
            >
              {recovery ? t("auth.totp.login_back") : t("auth.totp.login_recovery")}
            </Button>
          </form>
        ) : (
          <>
            <form className="flex flex-col gap-4" onSubmit={(event) => void handleSubmit(event)}>
              <Field label={t("auth.email")}>
                <Input
                  type="email"
                  autoComplete="email"
                  autoFocus
                  required
                  value={email}
                  onChange={(event) => setEmail(event.target.value)}
                />
              </Field>
              <Field label={t("auth.password")}>
                <Input
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                />
              </Field>
              <Button type="submit" disabled={submitting} className="w-full">
                {t("auth.login.submit")}
              </Button>
            </form>
            <PasskeyLoginOptions disabled={submitting} onError={setErrorKey} />
            {passkey === null ? null : passkey.emailRecovery ? (
              <p className="text-center text-sm text-muted-foreground">
                <Link className="font-medium text-primary hover:underline" to="/recover/email">
                  {t("auth.passkeys.email_recover_link")}
                </Link>
              </p>
            ) : passkey.enforcement === "all" ? (
              <Alert>{t("auth.passkeys.enforced_notice")}</Alert>
            ) : null}
          </>
        )}
      </div>
    </AuthShell>
  );
}
