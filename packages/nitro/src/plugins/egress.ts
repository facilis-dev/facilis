/**
 * Dev-only outbound egress bridge (D-229), mounted as a Nitro runtime plugin only in a dev
 * build. It patches the app realm's `globalThis.fetch` at boot: a patch installed in the Vite
 * process would miss the handlers under Vite's node-worker environment runner.
 */
import { EGRESS_ORIGIN_ENV } from "@facilis.dev/core";
import { definePlugin } from "nitro";

import { installEgressBridge } from "../egress/install.ts";
import { readEgressConfig } from "../egress/route.ts";
import { bootProjectConfig } from "../runtime/runtime-config-boot.ts";

const MISSING_ORIGIN_MESSAGE =
  "[facilis] egress is enabled but FACILIS_IDE_ORIGIN is not set; server calls go direct (not through the IDE bridge)";

export default definePlugin(() => {
  try {
    const { config } = bootProjectConfig();
    const egress = readEgressConfig(config?.egress);
    // Disabled egress and an enabled section with no targets are both "installs nothing".
    if (!egress.enabled || egress.targets.length === 0) return;

    const ideOrigin = process.env[EGRESS_ORIGIN_ENV] ?? "";
    if (ideOrigin.trim() === "") {
      // One fixed line, no values: a plain `pnpm dev` outside the IDE is a valid setup and
      // the developer needs to know why the declared integration is not being bridged.
      console.warn(MISSING_ORIGIN_MESSAGE);
      return;
    }

    installEgressBridge({
      targets: egress.targets,
      ideOrigin,
      warn: (message) => console.warn(message),
    });
  } catch {
    // A convenience patch must never take the dev server down at boot; the config loader
    // already reports a malformed project config through the warning contract.
  }
});
