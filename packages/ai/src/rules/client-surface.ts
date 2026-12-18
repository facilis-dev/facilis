/**
 * Rule 25 `client-surface-declared` (D-20261206, SPEC §8.9): a patch may add a browser
 * capability only when the code declares it at both levels. The analyzer already classifies
 * the effective project; this rule turns a patched undeclared/unknown client site, or a
 * client policy entry without a non-empty reason, into a blocking finding, so the IDE never
 * writes a capability the security export would have to report as undeclared.
 */
import type { EffectiveState } from "../overlay.ts";
import { CONFIG_PATH, normalizeProjectPath } from "../paths.ts";
import type { ValidationError } from "../types.ts";

const RULE = "client-surface-declared";

function finding(
  file: string,
  line: number | undefined,
  message: string,
  fix_hint: string,
): ValidationError {
  return {
    rule: RULE,
    severity: "error",
    file,
    ...(line === undefined ? {} : { line }),
    message,
    fix_hint,
  };
}

export function clientSurfaceDeclarationErrors(state: EffectiveState): ValidationError[] {
  const errors: ValidationError[] = [];
  const patched = (file: string): boolean => state.patchedPaths.has(normalizeProjectPath(file));
  const client = state.analysis.surface.client;

  for (const usage of client.used) {
    if (!patched(usage.source.file)) continue;
    if (usage.class !== "undeclared" && usage.class !== "unknown") continue;
    const label =
      usage.kind === null ? "This browser capability" : 'Browser capability "' + usage.kind + '"';
    errors.push(
      finding(
        usage.source.file,
        usage.source.line,
        label + " is " + usage.class + " client surface: no matching declaration justifies it.",
        "Wrap the call in requestClientCapability(kind, { reason, request }) from @facilis.dev/core/client and declare the same kind and reason in facilis.config.ts client.capabilities (D-20261206, SPEC §8.9).",
      ),
    );
  }

  // The policy entry itself can be the defect (missing/empty reason, duplicate kind, unreadable
  // config): the analyzer reports it as an unknown fact at its own source in facilis.config.ts.
  for (const fact of client.unknown) {
    if (normalizeProjectPath(fact.source.file) !== CONFIG_PATH) continue;
    if (!patched(fact.source.file)) continue;
    errors.push(
      finding(
        fact.source.file,
        fact.source.line,
        "Client capability policy is unknown: " + fact.reason + ".",
        "Declare every client.capabilities entry as { kind, reason } with a non-empty reason and no duplicate kind (D-20261206, SPEC §8.9).",
      ),
    );
  }

  return errors;
}
