import { Toaster as Sonner, toastClassNames, type ToasterProps } from "@facilis.dev/frontend";
import { useTheme } from "../../lib/theme.ts";

/**
 * Sonner's toaster wired to the project theme store instead of next-themes. The toast role
 * tokens are the package's `toast-surface` utility, not an inline style object.
 */
function Toaster(props: ToasterProps) {
  const { theme } = useTheme();

  return <Sonner theme={theme} className={toastClassNames.root} {...props} />;
}

export { Toaster };
