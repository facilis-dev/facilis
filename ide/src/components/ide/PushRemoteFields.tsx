import type { ChangeEvent, ReactNode } from "react";
import { Input } from "@/components/ui/input";
import { t } from "@/i18n";
import { useFormError } from "./FormError";
import { TokenHelp } from "./TokenHelp";

function Field(props: { label: string; hint?: ReactNode; error?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label className="flex flex-col gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">{props.label}</span>
        {props.children}
        {props.hint !== undefined && (
          <span className="text-xs text-muted-foreground">{props.hint}</span>
        )}
      </label>
      {props.error}
    </div>
  );
}

export interface PushRemoteFieldsProps {
  /** Optional "sign in with GitHub" block rendered under the token field (D-082). */
  signIn?: ReactNode;
  /** The tab already holds a GitHub session: show it instead of asking for a token (D-082). */
  signedIn: boolean;
  repository: string;
  token: string;
  tokenInvalid: boolean;
  createBranch: boolean;
  branch: string;
  message: string;
  authorName: string;
  authorEmail: string;
  busy: boolean;
  onRepository: (event: ChangeEvent<HTMLInputElement>) => void;
  onToken: (event: ChangeEvent<HTMLInputElement>) => void;
  onCreateBranch: (createBranch: boolean) => void;
  onBranch: (event: ChangeEvent<HTMLInputElement>) => void;
  onMessage: (event: ChangeEvent<HTMLInputElement>) => void;
  onAuthorName: (event: ChangeEvent<HTMLInputElement>) => void;
  onAuthorEmail: (event: ChangeEvent<HTMLInputElement>) => void;
}

/**
 * The publish dialog's form. Props-in/props-out: every edit is reported to the dialog,
 * which owns the plan invalidation and the token's lifetime (D-078).
 */
export function PushRemoteFields(props: PushRemoteFieldsProps) {
  const busy = props.busy;
  const tokenError = useFormError(
    !props.signedIn && props.tokenInvalid ? t("push.tokenInvalid") : null,
  );
  return (
    <div className="flex flex-col gap-3">
      <Field label={t("push.repository")} hint={t("push.repositoryHint")}>
        <Input
          autoFocus
          value={props.repository}
          onChange={props.onRepository}
          placeholder={t("push.repositoryPlaceholder")}
          disabled={busy}
        />
      </Field>

      {props.signedIn ? (
        <div className="flex flex-col gap-1">
          {props.signIn}
          <span className="text-xs text-muted-foreground">{t("push.sessionHint")}</span>
        </div>
      ) : (
        <>
          <Field label={t("push.token")} hint={t("push.tokenHint")} error={tokenError.node}>
            <Input
              type="password"
              autoComplete="off"
              spellCheck={false}
              value={props.token}
              onChange={props.onToken}
              placeholder={t("push.tokenPlaceholder")}
              disabled={busy}
              {...tokenError.controlProps}
            />
            <TokenHelp write />
          </Field>
          {props.signIn}
        </>
      )}

      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          className="size-4 accent-primary"
          checked={props.createBranch}
          disabled={busy}
          onChange={(event) => props.onCreateBranch(event.target.checked)}
        />
        <span>{t("push.createBranch")}</span>
      </label>

      <Field
        label={props.createBranch ? t("push.newBranchName") : t("push.branch")}
        hint={t("push.branchHint")}
      >
        <Input
          value={props.branch}
          onChange={props.onBranch}
          placeholder={t("push.branchPlaceholder")}
          disabled={busy}
        />
      </Field>

      <Field label={t("push.message")}>
        <Input value={props.message} onChange={props.onMessage} disabled={busy} />
      </Field>

      <Field label={t("push.author")} hint={t("push.authorHint")}>
        <div className="flex gap-2">
          <Input
            value={props.authorName}
            onChange={props.onAuthorName}
            placeholder={t("push.authorName")}
            aria-label={t("push.authorName")}
            disabled={busy}
          />
          <Input
            type="email"
            value={props.authorEmail}
            onChange={props.onAuthorEmail}
            placeholder={t("push.authorEmail")}
            aria-label={t("push.authorEmail")}
            disabled={busy}
          />
        </div>
      </Field>
    </div>
  );
}
