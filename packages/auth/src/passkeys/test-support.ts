import { webcrypto } from "node:crypto";
import { encodeCBOR, type CBORType } from "@levischuck/tiny-cbor";
import { isoBase64URL } from "@simplewebauthn/server/helpers";
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from "@simplewebauthn/server";

/**
 * Software WebAuthn authenticator for tests (D-20261206-passkey-authentication, Verification).
 *
 * It models a platform authenticator with a P-256 key over WebCrypto: `fmt: "none"` attestation,
 * `AT` registration authData with the COSE key, and assertions signed over
 * `authData || sha256(clientDataJSON)`. WebCrypto returns ECDSA signatures as raw `r||s`, while
 * @simplewebauthn/server's unwrapEC2Signature expects DER, so the raw pair is re-encoded here.
 * Not shipped: tsconfig.build.json excludes it, like `src/test-support.ts`.
 */

const FLAG_USER_PRESENT = 0x01;
const FLAG_USER_VERIFIED = 0x04;
const FLAG_ATTESTED_CREDENTIAL = 0x40;
const AAGUID_LENGTH = 16;
const CREDENTIAL_ID_BYTES = 32;

/** The ArrayBuffer-backed array the WebAuthn helpers and tiny-cbor accept. */
type Bytes = ReturnType<Uint8Array["slice"]>;

export interface RegisterCeremonyInput {
  readonly options: PublicKeyCredentialCreationOptionsJSON;
  /** The origin the browser page would report. */
  readonly origin: string;
  /** Simulates an authenticator created for another RP ID (the library must reject it). */
  readonly rpId?: string;
  /** Simulates a response from another origin (the library must reject it). */
  readonly originOverride?: string;
  readonly userVerified?: boolean;
}

export interface AuthenticateCeremonyInput {
  readonly options: PublicKeyCredentialRequestOptionsJSON;
  readonly origin: string;
  readonly rpId?: string;
  readonly originOverride?: string;
  readonly userVerified?: boolean;
}

export interface SoftwareAuthenticatorOptions {
  readonly transports?: readonly string[];
  /** Start the signature counter above zero to model an authenticator with prior use. */
  readonly counterStart?: number;
}

function randomBytes(length: number): Bytes {
  return webcrypto.getRandomValues(new Uint8Array(length));
}

function concat(arrays: readonly Bytes[]): Bytes {
  const length = arrays.reduce((total, array) => total + array.length, 0);
  const combined = new Uint8Array(length);
  let offset = 0;
  for (const array of arrays) {
    combined.set(array, offset);
    offset += array.length;
  }
  return combined;
}

function uint16(value: number): Bytes {
  return new Uint8Array([(value >> 8) & 0xff, value & 0xff]);
}

function uint32(value: number): Bytes {
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

async function sha256(bytes: Bytes): Promise<Bytes> {
  return new Uint8Array(await webcrypto.subtle.digest("SHA-256", bytes));
}

function utf8(value: string): Bytes {
  return new TextEncoder().encode(value);
}

function flags(userVerified: boolean, attested: boolean): Bytes {
  let value = FLAG_USER_PRESENT;
  if (userVerified) value |= FLAG_USER_VERIFIED;
  if (attested) value |= FLAG_ATTESTED_CREDENTIAL;
  return new Uint8Array([value]);
}

/** DER SEQUENCE { INTEGER r, INTEGER s }, the encoding WebCrypto's verify caller expects. */
function rawSignatureToDer(raw: Bytes): Bytes {
  if (raw.length !== 64) throw new Error("ECDSA signature must be a raw 64-byte r||s pair");
  const body = concat([derInteger(raw.slice(0, 32)), derInteger(raw.slice(32))]);
  return concat([new Uint8Array([0x30, body.length]), body]);
}

function derInteger(bytes: Bytes): Bytes {
  let start = 0;
  // A DER INTEGER is minimal: strip leading zero bytes, keeping at least one.
  while (start < bytes.length - 1 && bytes[start] === 0) start += 1;
  let body = bytes.slice(start);
  // A high bit means "negative"; prefix 0x00 so the value stays positive.
  if (((body[0] ?? 0) & 0x80) !== 0) body = concat([new Uint8Array([0]), body]);
  return concat([new Uint8Array([0x02, body.length]), body]);
}

async function cosePublicKey(key: webcrypto.CryptoKey): Promise<Bytes> {
  const jwk = await webcrypto.subtle.exportKey("jwk", key);
  if (jwk.kty !== "EC" || jwk.crv !== "P-256" || jwk.x === undefined || jwk.y === undefined) {
    throw new Error("the software authenticator needs a P-256 EC key");
  }
  const entries: Array<[number, CBORType]> = [
    [1, 2], // kty: EC2
    [3, -7], // alg: ES256
    [-1, 1], // crv: P-256
    [-2, isoBase64URL.toBuffer(jwk.x)],
    [-3, isoBase64URL.toBuffer(jwk.y)],
  ];
  // Re-wrap so the bytes are backed by a plain ArrayBuffer (the helper types require it).
  return new Uint8Array(encodeCBOR(new Map(entries)));
}

export class SoftwareAuthenticator {
  readonly transports: readonly string[];
  private privateKey: webcrypto.CryptoKey | null = null;
  private credentialId: Bytes | null = null;
  private signatureCounter: number;

  constructor(options: SoftwareAuthenticatorOptions = {}) {
    this.transports = options.transports ?? ["internal"];
    this.signatureCounter = options.counterStart ?? 0;
  }

  /** The current signature counter, so a test can assert the stored value advanced. */
  get counter(): number {
    return this.signatureCounter;
  }

  /** base64url credential id; available only after `register`. */
  get credentialIdBase64Url(): string | null {
    return this.credentialId === null ? null : isoBase64URL.fromBuffer(this.credentialId);
  }

  async register(input: RegisterCeremonyInput): Promise<RegistrationResponseJSON> {
    const keyPair = (await webcrypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    )) as webcrypto.CryptoKeyPair;
    this.privateKey = keyPair.privateKey;
    const credentialId = randomBytes(CREDENTIAL_ID_BYTES);
    this.credentialId = credentialId;
    this.signatureCounter = 0;

    const rpId = input.rpId ?? input.options.rp.id;
    if (rpId === undefined) throw new Error("registration options carry no RP ID");
    const clientDataJSON = utf8(
      JSON.stringify({
        type: "webauthn.create",
        challenge: input.options.challenge,
        origin: input.originOverride ?? input.origin,
        crossOrigin: false,
      }),
    );
    const authenticatorData = concat([
      await sha256(utf8(rpId)),
      flags(input.userVerified ?? true, true),
      uint32(this.signatureCounter),
      new Uint8Array(AAGUID_LENGTH),
      uint16(credentialId.length),
      credentialId,
      await cosePublicKey(keyPair.publicKey),
    ]);
    const attestationObject = new Uint8Array(
      encodeCBOR(
        new Map<string, CBORType>([
          ["fmt", "none"],
          ["attStmt", new Map()],
          ["authData", authenticatorData],
        ]),
      ),
    );

    return {
      id: isoBase64URL.fromBuffer(credentialId),
      rawId: isoBase64URL.fromBuffer(credentialId),
      response: {
        clientDataJSON: isoBase64URL.fromBuffer(clientDataJSON),
        attestationObject: isoBase64URL.fromBuffer(attestationObject),
        transports: [...this.transports],
      },
      clientExtensionResults: {},
      type: "public-key",
    };
  }

  async authenticate(input: AuthenticateCeremonyInput): Promise<AuthenticationResponseJSON> {
    const privateKey = this.privateKey;
    const credentialId = this.credentialId;
    if (privateKey === null || credentialId === null) {
      throw new Error("register the software authenticator before authenticating");
    }
    this.signatureCounter += 1;

    const rpId = input.rpId ?? input.options.rpId;
    if (rpId === undefined) throw new Error("authentication options carry no RP ID");
    const clientDataJSON = utf8(
      JSON.stringify({
        type: "webauthn.get",
        challenge: input.options.challenge,
        origin: input.originOverride ?? input.origin,
        crossOrigin: false,
      }),
    );
    const authenticatorData = concat([
      await sha256(utf8(rpId)),
      flags(input.userVerified ?? true, false),
      uint32(this.signatureCounter),
    ]);
    const signature = await webcrypto.subtle.sign(
      { name: "ECDSA", hash: "SHA-256" },
      privateKey,
      concat([authenticatorData, await sha256(clientDataJSON)]),
    );

    return {
      id: isoBase64URL.fromBuffer(credentialId),
      rawId: isoBase64URL.fromBuffer(credentialId),
      response: {
        clientDataJSON: isoBase64URL.fromBuffer(clientDataJSON),
        authenticatorData: isoBase64URL.fromBuffer(authenticatorData),
        signature: isoBase64URL.fromBuffer(rawSignatureToDer(new Uint8Array(signature))),
      },
      clientExtensionResults: {},
      type: "public-key",
    };
  }
}
