import { useEffect, useMemo, useState, type FormEvent } from "react";
import { toast } from "@facilis.dev/frontend";
import { requestClientCapability } from "@facilis.dev/core/client";
import { t } from "@facilis.dev/core/i18n";
import { Alert } from "./ui/alert.tsx";
import { Button } from "./ui/button.tsx";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "./ui/card.tsx";
import { Field } from "./ui/field.tsx";
import { Input } from "./ui/input.tsx";
import { RecoveryCodesDialog } from "./recovery-codes-dialog.tsx";
import { useLocale } from "../lib/i18n.tsx";
import { useSession } from "../lib/session.tsx";
import {
  confirmTotpEnrollment,
  disableTotp,
  fetchTotpStatus,
  normalizeTotpCodeInput,
  startTotpEnrollment,
  type TotpEnrollmentStart,
  type TotpResult,
  type TotpStatus,
} from "../lib/totp.ts";

/**
 * The account's second-factor surface (D-20261211): enable with a secret and one code, show the
 * recovery codes exactly once, disable behind the current password. It renders nothing when the
 * framework feature answers 404, exactly like the passkey section.
 */
export function TotpSettings() {
  const { session } = useSession();
  const { locale } = useLocale();
  const [visible, setVisible] = useState(true);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState<TotpStatus | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [enrollment, setEnrollment] = useState<TotpEnrollmentStart | null>(null);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [disabling, setDisabling] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState<readonly string[] | null>(null);
  const [copied, setCopied] = useState(false);

  const dateFormatter = useMemo(
    () => new Intl.DateTimeFormat(locale, { dateStyle: "medium" }),
    [locale],
  );
  const passkeyOnly = session?.passkeyOnly === true;
  const hasPassword = session?.hasPassword ?? true;
  const canDisable = !passkeyOnly && hasPassword;

  useEffect(() => {
    let active = true;
    void fetchTotpStatus().then((result) => {
      if (!active) return;
      setLoading(false);
      if (result.status === "ok") setStatus(result.value);
      if (result.status === "disabled") setVisible(false);
      if (result.status === "error") setErrorKey(result.messageKey);
    });
    return () => {
      active = false;
    };
  }, []);

  /** Shared exit for every mutation: hide when disabled, stop when the call failed. */
  function settle(result: TotpResult<unknown>): boolean {
    if (result.status === "disabled") {
      setVisible(false);
      return true;
    }
    if (result.status === "error") {
      setErrorKey(result.messageKey);
      return true;
    }
    return false;
  }

  async function beginEnrollment(): Promise<void> {
    setErrorKey(null);
    setBusy(true);
    try {
      const result = await startTotpEnrollment();
      if (settle(result) || result.status !== "ok") return;
      setEnrollment(result.value);
      setCode("");
      setCopied(false);
    } finally {
      setBusy(false);
    }
  }

  async function confirmEnrollment(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorKey(null);
    setBusy(true);
    try {
      const result = await confirmTotpEnrollment(code);
      if (settle(result) || result.status !== "ok") return;
      setEnrollment(null);
      setCode("");
      setRecoveryCodes(result.value);
      setStatus({ enabled: true, confirmedAt: new Date().toISOString() });
      toast.success(t("auth.totp.enabled_toast"));
    } finally {
      setBusy(false);
    }
  }

  async function disable(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setErrorKey(null);
    setBusy(true);
    try {
      const result = await disableTotp(password);
      if (settle(result)) return;
      setDisabling(false);
      setPassword("");
      setStatus({ enabled: false, confirmedAt: null });
      toast.success(t("auth.totp.disabled_toast"));
    } finally {
      setBusy(false);
    }
  }

  async function copySecret(): Promise<void> {
    if (enrollment === null) return;
    try {
      const result = await requestClientCapability("clipboard-write", {
        reason: "Copy a recovery code or TOTP secret from the account settings",
        request: () => navigator.clipboard.writeText(enrollment.secret),
      });
      setCopied(result.outcome === "granted");
    } catch {
      // The key stays readable on screen; a denied clipboard is not worth an error.
      setCopied(false);
    }
  }

  if (loading || !visible) return null;

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("auth.totp.section_title")}</CardTitle>
        <CardDescription>{t("auth.totp.section_description")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {errorKey === null ? null : <Alert variant="destructive">{t(errorKey)}</Alert>}

        {status?.enabled === true ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">
              {status.confirmedAt === null
                ? t("auth.totp.enabled_state")
                : t("auth.totp.enabled_since", {
                    date: dateFormatter.format(new Date(status.confirmedAt)),
                  })}
            </p>
            {canDisable ? null : (
              <p className="text-xs text-muted-foreground">{t("auth.totp.disable_unavailable")}</p>
            )}
            {!disabling || !canDisable ? (
              <Button
                variant="outline"
                size="sm"
                disabled={busy || !canDisable}
                onClick={() => setDisabling(true)}
              >
                {t("auth.totp.disable")}
              </Button>
            ) : (
              <form
                className="flex flex-col gap-3 sm:flex-row sm:items-end"
                onSubmit={(event) => void disable(event)}
              >
                <Field label={t("auth.totp.disable_password_label")} className="flex-1">
                  <Input
                    type="password"
                    autoComplete="current-password"
                    required
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                  />
                </Field>
                <div className="flex gap-2">
                  <Button type="submit" variant="outline" disabled={busy}>
                    {t("auth.totp.disable_confirm")}
                  </Button>
                  <Button type="button" variant="ghost" onClick={() => setDisabling(false)}>
                    {t("auth.totp.cancel")}
                  </Button>
                </div>
              </form>
            )}
          </div>
        ) : enrollment === null ? (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-muted-foreground">{t("auth.totp.disabled_hint")}</p>
            <Button size="sm" disabled={busy} onClick={() => void beginEnrollment()}>
              {t("auth.totp.enable")}
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <span className="text-sm font-medium">{t("auth.totp.secret_label")}</span>
              <code className="block overflow-x-auto rounded-lg border border-border bg-muted/50 p-3 font-mono text-sm select-all">
                {enrollment.secret}
              </code>
              <span className="text-xs text-muted-foreground">{t("auth.totp.secret_hint")}</span>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={() => void copySecret()}>
              {copied ? t("auth.totp.copied") : t("auth.totp.copy_secret")}
            </Button>
            <div className="flex flex-col gap-1">
              <span className="text-xs font-medium text-muted-foreground">
                {t("auth.totp.otpauth_label")}
              </span>
              <a
                className="overflow-x-auto text-xs break-all text-primary hover:underline"
                href={enrollment.otpauthUri}
              >
                {enrollment.otpauthUri}
              </a>
            </div>
            <form
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
              onSubmit={(event) => void confirmEnrollment(event)}
            >
              <Field label={t("auth.totp.confirm_label")} className="flex-1">
                <Input
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(event) => setCode(normalizeTotpCodeInput(event.target.value))}
                />
              </Field>
              <div className="flex gap-2">
                <Button type="submit" disabled={busy || code.length !== 6}>
                  {t("auth.totp.confirm")}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => {
                    setEnrollment(null);
                    setCode("");
                  }}
                >
                  {t("auth.totp.cancel")}
                </Button>
              </div>
            </form>
          </div>
        )}
      </CardContent>

      {recoveryCodes === null ? null : (
        <RecoveryCodesDialog
          open
          codes={recoveryCodes}
          titleKey="auth.totp.recovery_codes_title"
          descriptionKey="auth.totp.recovery_codes_description"
          onClose={() => setRecoveryCodes(null)}
        />
      )}
    </Card>
  );
}
