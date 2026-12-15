import { Toaster, toast, type ToasterProps } from "sonner";

/**
 * The toast surface's class hooks.
 *
 * Tailwind v4 does not scan node_modules, so a class written only in this package is emitted
 * only because the stylesheet registers these compiled sources (`@source "./dist"` in
 * styles.css). `toast-surface` is a custom utility defined there and referenced nowhere else:
 * if the registration breaks, the utility silently disappears from every project's CSS, and
 * src/styles.test.ts turns red.
 */
export const toastClassNames = {
  /** Sonner's root element plus the project's toast tokens (`@utility toast-surface`). */
  root: "toaster group toast-surface",
} as const;

export { Toaster, toast, type ToasterProps };
