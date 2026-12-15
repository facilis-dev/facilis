/**
 * The framework's frontend dependency surface (D-20261213-the-example-dependency-surface-is-the-frameworks-install-surface).
 *
 * A generated project declares only `@facilis.dev/*`, `react`, `react-dom` and `vite`; the
 * UI stack's libraries arrive through this package instead of the project's own manifest. It
 * carries dependencies and a stylesheet, never components: those stay copied into the
 * project's `src/components/ui` (D-090), and there is no component kit (D-096).
 *
 * `react` is an optional peer, so a project keeps the single React instance it declares.
 */
export { clsx, cn, cva, twMerge, type ClassValue, type VariantProps } from "./class-names.ts";
export * from "./base-ui.ts";
export * from "./icons.ts";
export { Toaster, toast, toastClassNames, type ToasterProps } from "./toast.ts";
