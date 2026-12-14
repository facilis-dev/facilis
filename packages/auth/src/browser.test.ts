import { startRegistration } from "@simplewebauthn/browser";
import { describe, expect, it } from "vitest";

import {
  browserSupportsWebAuthn,
  startAuthentication,
  startRegistration as reexported,
} from "./browser.ts";

describe("@facilis.dev/auth/browser", () => {
  it("re-exports the browser WebAuthn helpers from the package's own dependency", () => {
    expect(reexported).toBe(startRegistration);
    expect(typeof browserSupportsWebAuthn).toBe("function");
    expect(typeof startAuthentication).toBe("function");
  });
});
