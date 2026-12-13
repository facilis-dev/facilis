# @facilis.dev/vite

The **Vite preset** (epic #347,
D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface): one import in a
project's `vite.config.ts` instead of the four decisions every example repeated, and the two Vite
plugin packages fewer manifests to declare.

- **Root** — `facilis(options?)`: the full-stack config. Composes `tailwindcss()`, the framework's
  `facilis()` (which mounts Nitro, `@facilis.dev/nitro` §5.6) and `react()`, and supplies the
  framework defaults.
- **`./static`** — `staticApp(options?)`: the static-template config, `tailwindcss()` and
  `react()` without the Nitro mount. The project passes its build-time `prerender()` pass through
  `plugins`, because that allowlist is the project's declared surface (D-202).

Both return a plain Vite config object with the defaults a project would otherwise repeat:

- `cacheDir: ".vite-cache"` — the VM never mirrors `node_modules`, so the optimizer cache must
  live at the project root to survive a boot.
- `resolve.alias["~"]` — the project root, where server routes import `~/facilis.config`.
- `server.port = 3000`, `strictPort`, and the `facilis.home` dev vhosts the sandbox proxy
  forwards.

A project overrides only what it changes: `config` merges a partial Vite config over the
defaults, `plugins` appends its own plugins.

```ts
// full-stack
import { facilis } from "@facilis.dev/vite";

export default facilis({
  config: { server: { port: 3000 } },
});

// static
import { prerender } from "@facilis.dev/nitro/prerender";
import { staticApp } from "@facilis.dev/vite/static";

export default staticApp({
  plugins: [prerender({ routes: ["/", "/about"], origin: "https://example.com" })],
});
```

`vite` stays a **peer**: the project owns the binary the template's scripts run. The package owns
`@vitejs/plugin-react`, `@tailwindcss/vite` and `tailwindcss` at the repository's exact versions,
so a generated project has one React transform and one Tailwind engine, and it must pin the same
`tailwindcss` version as `@facilis.dev/frontend` (the IDE build refuses the template when they
drift).
