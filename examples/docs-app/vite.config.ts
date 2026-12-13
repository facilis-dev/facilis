import { prerender } from "@facilis.dev/nitro/prerender";
import { staticApp } from "@facilis.dev/vite/static";

// A static template: the preset supplies the Tailwind layer, React and the framework defaults
// (project-root optimizer cache, "~" alias, port 3000, dev vhost allowlist), and there is no
// Nitro plugin — this site never boots a backend. prerender() is the build-time-only framework
// pass (D-202/D-168): it prerenders the declared public routes and hydrates the same React
// tree; the runtime stays framework-free. Replace origin with your own.
export default staticApp({
  plugins: [
    prerender({
      routes: [
        "/",
        "/docs",
        "/docs/getting-started",
        "/docs/guides",
        "/docs/guides/content-pipeline",
        "/docs/guides/navigation",
        "/docs/reference/frontmatter",
      ],
      origin: "https://docs.example.com",
    }),
  ],
});
