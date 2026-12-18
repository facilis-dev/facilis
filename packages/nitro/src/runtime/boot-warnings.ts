import type { RuntimeWarning } from "@facilis.dev/core";

import type { LoggingRuntime } from "./logging/runtime.ts";

/**
 * The process warning list: boot and runtime warnings are operator log lines now that the
 * dev manifest endpoint no longer exists. The array stays observable for in-process callers
 * and every push — including post-boot failures — also goes to the configured log sink.
 */
export function createLoggedWarnings(
  logging: LoggingRuntime,
  initial: readonly RuntimeWarning[],
  loggingWarnings: readonly RuntimeWarning[],
): RuntimeWarning[] {
  const log = logging.logger({ requestId: "boot", method: "BOOT", path: "boot" });
  const emit = (warning: RuntimeWarning): void => {
    log.warn(warning.message, {
      code: warning.code,
      ...(warning.section === undefined ? {} : { section: warning.section }),
      ...(warning.sourceFile === undefined ? {} : { sourceFile: warning.sourceFile }),
    });
  };
  const target: RuntimeWarning[] = [];
  const warnings: RuntimeWarning[] = new Proxy(target, {
    get(array, property, receiver) {
      if (property === "push") {
        return (...items: RuntimeWarning[]): number => {
          for (const item of items) emit(item);
          return array.push(...items);
        };
      }
      return Reflect.get(array, property, receiver);
    },
  });
  warnings.push(...initial, ...loggingWarnings);
  return warnings;
}
