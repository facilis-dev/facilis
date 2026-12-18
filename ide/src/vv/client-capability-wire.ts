// The preview -> Studio outcome transport for the client capability surface (D-20261206,
// SPEC §8.9). The dev-injected preview runtime posts one outcome per DSL invocation with the
// per-boot kernel token; the Studio validates origin, source frame and token, routes the
// entry to the owning preview tab, and ignores everything else (D-132, D-200).

import {
  CLIENT_CAPABILITY_KINDS,
  CLIENT_CAPABILITY_OUTCOMES,
  type ClientCapabilityKind,
  type ClientCapabilityOutcome,
  type ClientCapabilityReport,
} from "@facilis.dev/core/client";
import type { KernelBridge } from "./kernel";
import { kernelTokenOf, trustedOriginPredicate } from "./preview-token";

export const CLIENT_CAPABILITY_MESSAGE = "facilis:client-capability";
export const CLIENT_CAPABILITY_HELLO_MESSAGE = "facilis:client-capability-hello";
export const CLIENT_CAPABILITY_INIT_MESSAGE = "facilis:client-capability-init";
/** Bound on the session-only outcome list so a chatty app cannot grow the snapshot forever. */
export const CLIENT_CAPABILITY_OUTCOME_LIMIT = 200;

const MAX_REASON_LENGTH = 1024;
const MAX_AT_LENGTH = 64;

/** One session outcome as the controller keeps it: the report plus its owning tab. */
export interface ClientCapabilityOutcomeEntry extends ClientCapabilityReport {
  readonly tabId: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Validate one posted outcome; anything outside the v1 vocabulary is refused. */
export function parseClientCapabilityOutcome(value: unknown): ClientCapabilityReport | null {
  if (!isRecord(value)) return null;
  const { kind, outcome, reason, at } = value;
  if (typeof kind !== "string" || !(CLIENT_CAPABILITY_KINDS as readonly string[]).includes(kind)) {
    return null;
  }
  if (
    typeof outcome !== "string" ||
    !(CLIENT_CAPABILITY_OUTCOMES as readonly string[]).includes(outcome)
  ) {
    return null;
  }
  if (
    typeof reason !== "string" ||
    reason.trim().length === 0 ||
    reason.length > MAX_REASON_LENGTH
  ) {
    return null;
  }
  if (
    typeof at !== "string" ||
    at.length === 0 ||
    at.length > MAX_AT_LENGTH ||
    Number.isNaN(Date.parse(at))
  ) {
    return null;
  }
  return {
    kind: kind as ClientCapabilityKind,
    outcome: outcome as ClientCapabilityOutcome,
    reason,
    at,
  };
}

/** What the transport needs from the preview session (frames + outcome storage). */
export interface ClientCapabilityPreviewView {
  tabIdForSource(source: MessageEventSource | null): string | null;
  record(tabId: string, report: ClientCapabilityReport): void;
}

/** The session half: the current boot token and the trusted preview-origin rule. */
export interface ClientCapabilitySession {
  readonly token: string | null;
  isTrustedOrigin(origin: string): boolean;
}

export interface ClientCapabilityMessageEvent {
  readonly origin: string;
  readonly source: MessageEventSource | null;
  readonly data: unknown;
}

function replyToSource(source: MessageEventSource | null, message: unknown): void {
  const target = source as unknown as {
    postMessage?: (message: unknown, targetOrigin: string) => void;
  } | null;
  try {
    target?.postMessage?.(message, "*");
  } catch {
    // The frame went away between the hello and the reply.
  }
}

/** Handle one window message: origin and source first, then the message contract. */
export function handleClientCapabilityMessage(
  event: ClientCapabilityMessageEvent,
  view: ClientCapabilityPreviewView,
  session: ClientCapabilitySession,
): void {
  if (!session.isTrustedOrigin(event.origin)) return;
  if (!isRecord(event.data)) return;
  const tabId = view.tabIdForSource(event.source);
  if (tabId === null) return;
  const data = event.data;
  if (data.type === CLIENT_CAPABILITY_HELLO_MESSAGE) {
    if (session.token !== null) {
      replyToSource(event.source, {
        type: CLIENT_CAPABILITY_INIT_MESSAGE,
        kernelToken: session.token,
      });
    }
    return;
  }
  if (data.type !== CLIENT_CAPABILITY_MESSAGE) return;
  if (typeof data.kernelToken !== "string" || session.token === null) return;
  if (data.kernelToken !== session.token) return;
  const report = parseClientCapabilityOutcome(data.outcome);
  if (report === null) return;
  view.record(tabId, report);
}

/** Wire the controller's preview session to the outcome transport in one step. */
export function wirePreviewClientCapabilities(
  preview: { tabIdForSource(source: MessageEventSource | null): string | null },
  bridge: KernelBridge,
  record: (tabId: string, report: ClientCapabilityReport) => void,
): () => void {
  return wireClientCapabilityMessages(
    { tabIdForSource: (source) => preview.tabIdForSource(source), record },
    { token: kernelTokenOf(bridge), isTrustedOrigin: trustedOriginPredicate(bridge) },
  );
}

/** Listen for preview outcome messages; the returned function detaches the listener. */
export function wireClientCapabilityMessages(
  view: ClientCapabilityPreviewView,
  session: ClientCapabilitySession,
  target: Pick<Window, "addEventListener" | "removeEventListener"> = window,
): () => void {
  const onMessage = (event: MessageEvent): void => {
    handleClientCapabilityMessage(
      { origin: event.origin, source: event.source, data: event.data },
      view,
      session,
    );
  };
  target.addEventListener("message", onMessage);
  return () => target.removeEventListener("message", onMessage);
}
