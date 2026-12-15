import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
import { cva, type VariantProps } from "class-variance-authority";

/**
 * Conditional class names with Tailwind conflicts resolved: the shadcn `cn` helper, owned
 * once here instead of copied into every project's src/lib/utils.ts (D-20261213).
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export { clsx, cva, twMerge, type ClassValue, type VariantProps };
