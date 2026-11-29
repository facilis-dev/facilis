// A fresh project, and a project the framework gate just rewrote, install pins this
// release published — from a cache that predates them (issue #247).
//
// The kernel gives every process npm_config_prefer_offline=true: revalidating the
// persisted _cacache costs one conditional GET per cached packument per install (141
// measured on a second project), so the trade is deliberate. What it cannot survive is a
// version change: npm-registry-fetch picks 'force-cache' when prefer-offline is set and
// consults --prefer-online only when it is not, so a warm origin serves the previous
// release's document forever. Resolving the new exact pin against it fails ETARGET for a
// version the registry does serve, and `npm view` prints the old release too.
//
// `--no-prefer-offline` is npm's own per-invocation override — a CLI flag outranks both
// the env config and the project's .npmrc — so the revalidation is scoped to the install
// that follows the version change, never to the runs that follow it.

/** npm's CLI negation of `prefer-offline`; accepted by every npm install verb. */
export const PIN_CHANGING_INSTALL_FLAG = "--no-prefer-offline";

/**
 * The install step of a project whose package.json carries the current release's pins:
 * the template's own command, revalidating its packuments. Any other package manager
 * keeps the command verbatim — the flag is npm's alone.
 */
export function pinChangingInstall(install: string): string {
  const command = install.trim();
  const [program] = command.split(/\s+/);
  if (program !== "npm" || command.includes(PIN_CHANGING_INSTALL_FLAG)) return command;
  return `${command} ${PIN_CHANGING_INSTALL_FLAG}`;
}
