import type { FacilisConfig } from "../config.ts";
import { ENV_PREFIX, PUBLIC_ENV_PREFIX, envNameFor } from "./resolve.ts";
import { isSecretMarker, type FacilisRuntimeDeclaration } from "./schema.ts";

/** First line of a generated file; the CLI refuses to overwrite anything else. */
export const ENV_EXAMPLE_HEADER =
  "# .env.example — generated from facilis.config.ts by `pnpm facilis:env --example` (D-224); do not edit by hand.";

const HEADER = [
  ENV_EXAMPLE_HEADER,
  "# Deployment values live in the `runtime` and `public` sections of facilis.config.ts (D-224).",
  "# Outside the IDE, copy to `.env` and uncomment the lines you need: every entry is a comment,",
  "# so a copied file changes nothing, and no secret value is ever written here. Inside the IDE a",
  "# `.env` stops the IDE's dev server until Vivari #7 is fixed: start the app with the variable in",
  "# front of the command instead — `FACILIS_<KEY>=<value> npm run dev` — see docs/SECRETS.md.",
].join("\n");

/**
 * The `.env.example` text for one project (D-224): the declarations, never the environment.
 *
 * Every entry is commented out — a copied file is inert — and a secret is a marker, not a value,
 * so its line is always empty with a note that the environment is the only source. An active
 * `NAME=` line for a secret would make `cp .env.example .env` a fatal boot (D-224).
 */
export function renderEnvExample(config: FacilisConfig): string {
  const runtime = sortedEntries(config.runtime);
  const publicValues = sortedEntries(config.public);
  const lines = [
    HEADER,
    "",
    "# Runtime — server surface: FACILIS_<KEY> overrides the declared value at boot.",
  ];
  if (runtime.length === 0) lines.push("# (none declared)");
  for (const [key, value] of runtime) {
    const name = envNameFor(key, ENV_PREFIX);
    if (isSecretMarker(value)) {
      lines.push(`# ${name}=`);
      lines.push(
        "#   required: a secret is read only from the environment; no value is written to git.",
      );
    } else {
      lines.push(`# ${name}=${renderValue(value)}`);
    }
  }
  lines.push(
    "",
    "# Public — client surface: FACILIS_PUBLIC_<KEY> is baked into the client bundle, build time only.",
  );
  if (publicValues.length === 0) lines.push("# (none declared)");
  for (const [key, value] of publicValues) {
    lines.push(`# ${envNameFor(key, PUBLIC_ENV_PREFIX)}=${renderValue(value)}`);
  }
  return `${lines.join("\n")}\n`;
}

function sortedEntries(
  declarations: Readonly<Record<string, FacilisRuntimeDeclaration>>,
): [string, FacilisRuntimeDeclaration][] {
  return Object.entries(declarations).toSorted(([left], [right]) =>
    left < right ? -1 : left > right ? 1 : 0,
  );
}

/** A variable value: strings verbatim, JSON for arrays/objects, empty for an explicit null. */
function renderValue(value: FacilisRuntimeDeclaration): string {
  if (value === null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") return String(value);
  return JSON.stringify(value);
}
