import { z } from "zod";

/**
 * The `egress` section of `facilis.config.ts` (D-229, SPEC §7.1).
 *
 * A generated project's server code (Nitro routes, jobs) reaches an external backend with an
 * ordinary `fetch`. Deployed, that is a Node request and CORS does not exist; in the IDE
 * preview the "server" runs inside the WebContainer, so its outbound fetch is a browser fetch
 * in `cors` mode and a backend that sends no `access-control-allow-origin` fails.
 *
 * The declaration is the whitelist: a host that is not a target is never bridged, and a
 * method or header that is not listed is never forwarded. The section is build-time config,
 * neither `runtime` nor `public` (D-224): it decides what the dev-only bridge may do, and a
 * production boot installs nothing (D-229).
 */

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

/** The methods a target may allow. `OPTIONS` is listed because a custom preflight is legal. */
export const EGRESS_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"] as const;
export type EgressMethod = (typeof EGRESS_METHODS)[number];

/** Read-only by default: a target must opt into every method that can change upstream state. */
export const DEFAULT_EGRESS_METHODS: readonly EgressMethod[] = ["GET", "HEAD"];

/** The request headers a target forwards unless it declares its own list. */
export const DEFAULT_EGRESS_HEADERS: readonly string[] = ["accept", "content-type"];

/**
 * Headers the bridge never forwards in either direction, whatever a target declares (D-229):
 * the credential carries no authority across a host boundary, the hop-by-hop headers describe
 * one connection, and `host`/`origin`/`referer` would tell the upstream about the tab.
 */
export const FORBIDDEN_EGRESS_HEADERS: ReadonlySet<string> = new Set([
  "cookie",
  "set-cookie",
  "host",
  "origin",
  "referer",
  "content-length",
  "connection",
  "keep-alive",
  "transfer-encoding",
  "te",
  "trailer",
  "upgrade",
  "proxy-authorization",
  "proxy-connection",
]);

/** One declared backend: the id names it in the bridge path, the origin is the only host. */
export interface FacilisEgressTarget {
  /** Short stable name the rewrite puts in the bridge path; lower-case, digits and dashes. */
  readonly id: string;
  /** Scheme + host + optional port, exactly as the server code would call it. */
  readonly origin: string;
  /** Methods the bridge may forward to this target. */
  readonly methods: readonly EgressMethod[];
  /** Request headers the bridge may forward to this target. */
  readonly headers: readonly string[];
}

/** The resolved `egress` section. `{ enabled: false, targets: [] }` is the default. */
export interface FacilisEgressConfig {
  readonly enabled: boolean;
  readonly targets: readonly FacilisEgressTarget[];
}

/** Authored form: every key has a default, methods and headers may be omitted per target. */
export interface FacilisEgressTargetInput {
  readonly id: string;
  readonly origin: string;
  readonly methods?: readonly EgressMethod[];
  readonly headers?: readonly string[];
}

export interface FacilisEgressConfigInput {
  readonly enabled?: boolean;
  readonly targets?: readonly FacilisEgressTargetInput[];
}

export const DEFAULT_EGRESS_CONFIG: FacilisEgressConfig = { enabled: false, targets: [] };

const ID_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,30}[a-z0-9])?$/;
// RFC 9110 field-name characters, lower-case only: HTTP field names are case-insensitive and
// the bridge compares them that way, so accepting `Content-Type` would only hide the mismatch.
const HEADER_NAME_PATTERN = /^[a-z0-9!#$%&'*+.^_`|~-]+$/;

/**
 * The canonical origin of a declared target, or `null` when the value is not one.
 *
 * An origin here is a scheme, a host and an optional port — no path, query, fragment,
 * userinfo or wildcard — because it is compared byte-for-byte with the URL a route calls, and
 * a pattern would be an allowlist nobody can verify.
 */
export function parseEgressOrigin(value: string): string | null {
  if (value === "" || value.includes("*") || /\s/.test(value)) return null;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username !== "" || url.password !== "" || url.hostname === "") return null;
  if (url.search !== "" || url.hash !== "" || url.pathname !== "/") return null;
  // `url.origin` drops a default port; comparing it with the authored value is what rejects
  // `https://api.example.com/` and `https://api.example.com:443` instead of silently rewriting them.
  return url.origin === value ? url.origin : null;
}

const originSchema = z.string().superRefine((value, ctx) => {
  if (parseEgressOrigin(value) === null) {
    ctx.addIssue({
      code: "custom",
      message: "must be an absolute http(s) origin: scheme + host + optional port, no path",
    });
  }
});

const headerSchema = z.string().superRefine((value, ctx) => {
  if (value !== value.toLowerCase() || !HEADER_NAME_PATTERN.test(value)) {
    ctx.addIssue({ code: "custom", message: "must be a lower-case HTTP header name" });
    return;
  }
  if (FORBIDDEN_EGRESS_HEADERS.has(value)) {
    ctx.addIssue({ code: "custom", message: "is never forwarded by the egress bridge (D-229)" });
  }
});

const targetSchema = z.strictObject({
  id: z
    .string()
    .regex(ID_PATTERN, "must be 1-32 lower-case letters, digits or dashes (no leading dash)"),
  origin: originSchema,
  methods: z
    .array(z.enum(EGRESS_METHODS))
    .min(1)
    .default([...DEFAULT_EGRESS_METHODS]),
  headers: z.array(headerSchema).default([...DEFAULT_EGRESS_HEADERS]),
});

const sectionSchema = z
  .strictObject({
    enabled: z.boolean().default(DEFAULT_EGRESS_CONFIG.enabled),
    targets: z.array(targetSchema).default([]),
  })
  .superRefine((section, ctx) => {
    const ids = new Set<string>();
    const origins = new Set<string>();
    for (const [index, target] of section.targets.entries()) {
      if (ids.has(target.id)) {
        ctx.addIssue({
          code: "custom",
          path: ["targets", index, "id"],
          message: `"${target.id}" is declared twice`,
        });
      }
      ids.add(target.id);
      // Two ids for one origin would give the bridge two names for the same backend; the
      // deployment gate is keyed by id, so one of them would be an alias nobody approved.
      if (origins.has(target.origin)) {
        ctx.addIssue({
          code: "custom",
          path: ["targets", index, "origin"],
          message: `"${target.origin}" is declared twice`,
        });
      }
      origins.add(target.origin);
    }
  });

/** Zod schema for the authored `egress` section; `strictObject` rejects unknown keys. */
export const facilisEgressConfigSchema = sectionSchema.default(() => ({
  enabled: DEFAULT_EGRESS_CONFIG.enabled,
  targets: [],
}));
