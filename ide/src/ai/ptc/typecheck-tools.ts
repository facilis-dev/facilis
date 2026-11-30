// The typecheck tool handler (D-230): one no-argument call over the access seam.
//
// The seam owns the trust boundary (a fixed compiler and argument list), so this module only
// keeps the handler out of the 300-line router. Arguments are ignored rather than refused: an
// empty signature is the model's contract, and rejecting a stray field would spend a turn on
// something the call cannot misuse. The abort is the one option worth threading: it kills the
// compiler when the program that asked for it stops.

import type { TypecheckAccess } from "../typecheck-access";
import type { PtcJson } from "./protocol";

type Args = Record<string, unknown>;
type Options = { readonly signal?: AbortSignal };
export type TypecheckHandler = (args: Args, options?: Options) => Promise<PtcJson>;

/** The host carries the seam only when the IDE can run the compiler. */
export interface TypecheckToolHost {
  readonly typecheck?: TypecheckAccess;
}

export function createTypecheckHandlers(access: TypecheckAccess): Record<string, TypecheckHandler> {
  return {
    async typecheck(_args, options) {
      return access.run({ signal: options?.signal });
    },
  };
}
