# @facilis.dev/frontend

The frontend stack's **dependency and stylesheet surface** (epic #347,
D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface).

A generated project declares this package instead of `@base-ui/react`, `clsx`, `tailwind-merge`,
`class-variance-authority`, `lucide-react`, `sonner`, the Geist fontsource packages and
`tailwindcss`. It is not a component kit: the shadcn-style primitives stay copied into the
project's `src/components/ui` (D-090), and the v1 `@facilis.dev/ui` kit stays removed (D-096).

- **Root** — `cn` / `clsx` / `twMerge` / `cva` and their types, the Base UI parts the templates
  copy under a `Base` prefix (`BaseButton`, `BaseCheckbox`, `BaseDialog`, `BaseInput`,
  `BaseSelect`), the icon surface the templates use, and the toast hooks (`toast`, `Toaster`,
  `ToasterProps`, `toastClassNames`).
- **`./styles.css`** — the single route to `@import "tailwindcss"` for a project. It also imports
  the Geist fonts, declares the `data-theme` dark variant and the `@utility toast-surface` role
  tokens, and registers the package's compiled sources.

```css
/* a project's src/styles.css: the package first, the project's theme after it */
@import "@facilis.dev/frontend/styles.css";

@theme inline {
  /* the project's role-token mapping */
}
```

## Why `@source "./dist"` is load-bearing

Tailwind v4 does not scan `node_modules`. A utility that only this package's compiled sources
mention — the `toast-surface` tokens the copied `Toaster` applies — is emitted only because the
stylesheet registers those sources; without it the class silently disappears from the CSS while
the build stays green. `src/styles.test.ts` builds a fixture and asserts the class is emitted,
then builds the same fixture with the registration broken and asserts it is not.

`react` is an **optional peer**: the project declares it and owns the single React instance, so this
package never introduces a second copy.
