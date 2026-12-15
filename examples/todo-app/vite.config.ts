import { facilis } from "@facilis.dev/vite";

// One dev server: the preset composes the Tailwind layer, facilis() — which mounts Nitro on the
// same origin (spec 10.6), reading its options from facilis.config.ts, so this file never names
// Nitro — and React. It also supplies the framework defaults a project would otherwise repeat:
// cacheDir ".vite-cache" (the VM never mirrors node_modules, so the optimizer cache must live at
// the project root), the "~" project-root alias, port 3000 and the dev vhost allowlist. This
// file names one plugin and the project's own overrides only.
export default facilis();
