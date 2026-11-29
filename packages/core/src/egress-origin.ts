// The browser-safe half of the egress contract (D-229), kept separate so the IDE can read
// it without entering the config surface (D-230).
//
// The IDE is a browser app: `packages/core/src/index.ts` reaches `@facilis.dev/db` through
// `route.ts`/`sudo.ts`, and `egress-config.ts` imports zod. A value import of either from
// `ide/src` pulled Drizzle and node: builtins into the Vite dev graph (issue #267), so the
// two strings both halves must agree on live here, with no imports at all.

/**
 * Where the IDE origin mounts the dev-only bridge (D-229). The project's adapter rewrites a
 * declared call to `<ide-origin><prefix>/<target-id>/<path>`; the IDE middleware owns exactly
 * that namespace, so both halves must agree on this string.
 */
export const EGRESS_BRIDGE_PREFIX = "/__facilis/dev/egress";

/**
 * The environment variable that carries the IDE origin into the project's dev-server process
 * (D-229). The IDE merges it into the run manifest's `env`, the kernel hands that to the run
 * shell, so the project's `process.env` has it with no vendor change.
 */
export const EGRESS_ORIGIN_ENV = "FACILIS_IDE_ORIGIN";
