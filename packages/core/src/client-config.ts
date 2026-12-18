import { z } from "zod";

import { CLIENT_CAPABILITY_KINDS, type ClientCapabilityKind } from "./client-capabilities.ts";

/** One project-policy entry in `facilis.config.ts` `client.capabilities` (SPEC §8.9). */
export interface ClientCapabilityDeclaration {
  readonly kind: ClientCapabilityKind;
  readonly reason: string;
  /** Provenance written by the IDE after the user confirmed an AI-authored declaration. */
  readonly confirmed?: { readonly at: string; readonly by: string };
}
export type ClientCapabilityDeclarationInput = ClientCapabilityDeclaration;

/** Parsed `client` section: the declared capability policy of a project. */
export interface FacilisClientConfig {
  readonly capabilities: readonly ClientCapabilityDeclaration[];
}
export interface FacilisClientConfigInput {
  readonly capabilities?: readonly ClientCapabilityDeclarationInput[];
}

export const DEFAULT_CLIENT_CONFIG: FacilisClientConfig = { capabilities: [] };

const confirmedSchema = z.strictObject({
  at: z.string().min(1),
  by: z.string().min(1),
});

const declarationSchema = z
  .strictObject({
    kind: z.enum(CLIENT_CAPABILITY_KINDS, {
      error: (issue) => `unknown client capability kind "${String(issue.input)}"`,
    }),
    reason: z.string(),
    confirmed: confirmedSchema.optional(),
  })
  .superRefine((declaration, ctx) => {
    if (declaration.reason.trim().length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["reason"],
        message: `client capability "${declaration.kind}" needs a non-empty reason`,
      });
    }
  });

const sectionSchema = z
  .strictObject({
    capabilities: z.array(declarationSchema).default([]),
  })
  .superRefine((section, ctx) => {
    const seen = new Set<ClientCapabilityKind>();
    for (const [index, declaration] of section.capabilities.entries()) {
      if (seen.has(declaration.kind)) {
        ctx.addIssue({
          code: "custom",
          path: ["capabilities", index, "kind"],
          message: `client capability "${declaration.kind}" is declared twice`,
        });
      }
      seen.add(declaration.kind);
    }
  });

/** Zod schema for the optional `client` section; defaults to no declared capabilities. */
export const facilisClientConfigSchema = sectionSchema.default(() => ({ capabilities: [] }));
