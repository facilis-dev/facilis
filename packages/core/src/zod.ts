/**
 * `@facilis.dev/core/zod`: the validator a project uses, re-exported from the package's own
 * `zod` dependency (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface).
 *
 * A project imports this instead of declaring `zod`, so there is one module instance: two copies
 * would break `instanceof` and type identity. It is deliberately outside the root barrel — the
 * root entry is server-heavy and a client bundle must not inherit it to get a validator (SPEC
 * §5.1).
 */
export { z } from "zod";
export type { ZodError, ZodIssue, ZodType } from "zod";
