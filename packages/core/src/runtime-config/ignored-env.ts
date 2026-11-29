// The environment names a runtime boot ignores instead of validating (D-224, D-229).
//
// They are not app config: the framework injects them, so a `FACILIS_` name would otherwise
// have to map to a `runtime` key the app never declared and the boot would fail. The IDE's
// dev-only egress origin did exactly that (issue #267): the manifest carried it, the project's
// process.env had it, and the preview answered 500 before it rendered anything.

/** Build-only switches: a runtime boot ignores them instead of failing (D-224). */
export const BUILD_ONLY_ENV = ["FACILIS_DEV_METRICS", "FACILIS_TELEMETRY_FE"] as const;

/**
 * Framework plumbing: the IDE's dev-only bridge origin (D-229). The project's adapter reads
 * it straight from `process.env`, so no `runtime` section may be asked to declare a key for
 * a value that is never part of the app's config.
 */
export const FRAMEWORK_ENV = ["FACILIS_IDE_ORIGIN"] as const;

const IGNORED_ENV = new Set<string>([...BUILD_ONLY_ENV, ...FRAMEWORK_ENV]);

/** True when a boot must skip this variable rather than validate it as an app key. */
export function isIgnoredEnv(name: string): boolean {
  return IGNORED_ENV.has(name);
}
