// The conventional client transport the IDE resolves explicitly (#251).
//
// @facilis.dev/analyze no longer defaults AnalyzeInput.transport: a network call is classified
// by its target, not by the module it comes from. The IDE still knows the template's helper
// (docs/findings/ast-dsl-contract.md §3.4), so it passes the spec at its boundary: api() call
// sites keep their page→route edges and src/lib/api.ts stays out of the page facts. Projects
// with a different helper are a follow-up (the project config has no transport seam yet).
import { CONVENTIONAL_TRANSPORT, type TransportSpec } from "@facilis.dev/analyze";

export const IDE_TRANSPORT: TransportSpec = CONVENTIONAL_TRANSPORT;
