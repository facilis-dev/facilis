import { fail } from "./errors.ts";
import type { FacilisRequest } from "./event.ts";

/**
 * Capped body reading shared by the route input parser (SPEC §8.2, SEC-09).
 *
 * The cap is enforced before the bytes are buffered: an over-cap `content-length` is refused
 * up front, and a stream without one is counted chunk by chunk and cancelled as soon as it
 * exceeds the cap. Kept apart from the schema/query/form orchestration so both stay under the
 * file-length limit.
 */

/**
 * The event surface this parser reads: the request plus the two context fields it consults.
 *
 * Structural on purpose, so both the outer request event (the wrapper parses before the route)
 * and the handler-visible event (a framework-owned route parses its own body) qualify without a
 * cast, while still carrying the storage cap a multipart form needs.
 */
export interface RequestInputEvent {
  readonly req: FacilisRequest;
  readonly context: {
    readonly params?: Record<string, string>;
    readonly facilis?: {
      readonly defaultTenantId?: string;
      readonly storage?: { readonly maxUploadBytes?: number };
    };
  };
}

/**
 * The web `Request` body stream. The structural `FacilisRequest` contract declares only the
 * readers, so the stream is probed without importing h3/nitro; `undefined` means the event is
 * a test double that only exposes `json()`/`formData()`.
 */
function bodyStream(event: RequestInputEvent): ReadableStream<Uint8Array> | null | undefined {
  const req = event.req as RequestInputEvent["req"] & {
    readonly body?: ReadableStream<Uint8Array> | null;
  };
  return req.body;
}

/** `content-length` when it is a plain decimal; a malformed header defers to the counter. */
function declaredBodyBytes(headers: Headers): number | undefined {
  const raw = headers.get("content-length");
  if (raw === null) return undefined;
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) ? parsed : undefined;
}

function payloadTooLarge(cap: number): BodyRead {
  return { ok: false, response: fail("payload_too_large", { maxBytes: cap }) };
}

function concatChunks(chunks: readonly Uint8Array[]): Uint8Array<ArrayBuffer> {
  let total = 0;
  for (const chunk of chunks) total += chunk.byteLength;
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return merged;
}

export type BodyRead =
  | { readonly ok: true; readonly bytes: Uint8Array<ArrayBuffer> | undefined }
  | { readonly ok: false; readonly response: Response };

/**
 * Reads the body under `cap`. An over-cap `content-length` is refused before touching the
 * stream; without the header the stream is counted chunk by chunk and cancelled as soon as it
 * exceeds the cap, so a chunked upload cannot buffer unbounded memory before the rejection.
 *
 * `bytes: undefined` means there is no stream to count (test doubles or a transport wrapper
 * exposing only the readers): the caller keeps the reader-method path and its limits.
 */
export async function readCappedBody(
  event: RequestInputEvent,
  cap: number,
  invalidDetails: unknown,
): Promise<BodyRead> {
  const declared = declaredBodyBytes(event.req.headers);
  if (declared !== undefined && declared > cap) return payloadTooLarge(cap);
  const stream = bodyStream(event);
  if (stream === null || stream === undefined) return { ok: true, bytes: undefined };
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- a body stream is consumed in order: each read is the next chunk, not an independent promise.
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > cap) {
        // Cancel instead of draining: the point of the cap is not to hold the payload.
        void reader.cancel().catch(() => undefined);
        return payloadTooLarge(cap);
      }
      chunks.push(value);
    }
  } catch {
    return { ok: false, response: fail("invalid_input", invalidDetails) };
  }
  return { ok: true, bytes: concatChunks(chunks) };
}
