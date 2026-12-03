import type { FacilisHandlerEvent } from "@facilis.dev/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deliverVerificationEmail,
  devVerificationNotice,
  redirectWith,
  verificationUrl,
} from "./email-verification.ts";

// D-156 and issue #286: development verifies a new account without a mailbox, and the dev sink
// says so instead of printing a link the caller consumes immediately.
const ENV_KEYS = [
  "NODE_ENV",
  "FACILIS_EMAIL_WEBHOOK_URL",
  "FACILIS_EMAIL_WEBHOOK_TOKEN",
  "FACILIS_PUBLIC_ORIGIN",
] as const;

const LINK = "http://localhost:3000/api/auth/verify-email?token=abc123";

let saved: Record<string, string | undefined>;

beforeEach(() => {
  saved = {};
  for (const key of ENV_KEYS) {
    saved[key] = process.env[key];
    delete process.env[key];
  }
});

afterEach(() => {
  for (const key of ENV_KEYS) {
    const value = saved[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function event(url: string): FacilisHandlerEvent {
  // Only req.url is read by verificationUrl; a full h3 event needs a running server.
  return { req: { url } } as unknown as FacilisHandlerEvent;
}

describe("deliverVerificationEmail", () => {
  it("verifies in development without a webhook and prints no link", async () => {
    process.env["NODE_ENV"] = "development";
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const delivered = await deliverVerificationEmail({ to: "prova@example.com", link: LINK });

    expect(delivered).toEqual({ delivered: false, devShortcut: true });
    expect(info).toHaveBeenCalledWith(devVerificationNotice("prova@example.com"));
    const printed = String(info.mock.calls[0]?.[0]);
    expect(printed).toContain("verified automatically");
    expect(printed).not.toContain("token=");
    expect(printed).not.toContain("abc123");
  });

  it("counts test as development too", async () => {
    process.env["NODE_ENV"] = "test";
    vi.spyOn(console, "info").mockImplementation(() => {});
    await expect(
      deliverVerificationEmail({ to: "prova@example.com", link: LINK }),
    ).resolves.toEqual({ delivered: false, devShortcut: true });
  });

  it("posts the link to the configured webhook with the bearer token", async () => {
    process.env["NODE_ENV"] = "production";
    process.env["FACILIS_EMAIL_WEBHOOK_URL"] = "https://mail.example.test/send";
    process.env["FACILIS_EMAIL_WEBHOOK_TOKEN"] = "webhook-token";
    const fetchMock = vi.fn(async (_input: string, _init: RequestInit): Promise<Response> => {
      return new Response("", { status: 202 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(
      deliverVerificationEmail({ to: "prova@example.com", link: LINK }),
    ).resolves.toEqual({
      delivered: true,
      devShortcut: false,
    });

    const [input, init] = fetchMock.mock.calls[0] ?? [];
    expect(input).toBe("https://mail.example.test/send");
    expect(init?.method).toBe("POST");
    expect(init?.headers).toEqual({
      "content-type": "application/json",
      authorization: "Bearer webhook-token",
    });
    const body = JSON.parse(String(init?.body)) as { to: string; text: string; subject: string };
    expect(body.to).toBe("prova@example.com");
    expect(body.text).toContain(LINK);
  });

  it("omits the authorization header when no webhook token is configured", async () => {
    process.env["NODE_ENV"] = "production";
    process.env["FACILIS_EMAIL_WEBHOOK_URL"] = "https://mail.example.test/send";
    const fetchMock = vi.fn(async (_input: string, _init: RequestInit): Promise<Response> => {
      return new Response("", { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);

    await deliverVerificationEmail({ to: "prova@example.com", link: LINK });

    expect(fetchMock.mock.calls[0]?.[1]?.headers).toEqual({ "content-type": "application/json" });
  });

  it("surfaces a rejected webhook so the caller can log it", async () => {
    process.env["NODE_ENV"] = "production";
    process.env["FACILIS_EMAIL_WEBHOOK_URL"] = "https://mail.example.test/send";
    vi.stubGlobal("fetch", async () => new Response("", { status: 503 }));

    await expect(deliverVerificationEmail({ to: "prova@example.com", link: LINK })).rejects.toThrow(
      "email webhook answered 503",
    );
  });

  it("fails closed in production without a webhook", async () => {
    process.env["NODE_ENV"] = "production";
    await expect(deliverVerificationEmail({ to: "prova@example.com", link: LINK })).rejects.toThrow(
      "FACILIS_EMAIL_WEBHOOK_URL is required in production",
    );
  });

  it("treats an unset NODE_ENV as production", async () => {
    await expect(deliverVerificationEmail({ to: "prova@example.com", link: LINK })).rejects.toThrow(
      "FACILIS_EMAIL_WEBHOOK_URL is required in production",
    );
  });
});

describe("verificationUrl", () => {
  it("keeps the preview prefix and the request origin", () => {
    expect(
      verificationUrl(event("http://localhost:3000/preview/3000/api/auth/register"), "abc123"),
    ).toBe("http://localhost:3000/preview/3000/api/auth/verify-email?token=abc123");
  });

  it("prefers the configured public origin", () => {
    process.env["FACILIS_PUBLIC_ORIGIN"] = "https://app.example.com/";
    expect(verificationUrl(event("http://localhost:3000/api/auth/register"), "abc123")).toBe(
      "https://app.example.com/api/auth/verify-email?token=abc123",
    );
  });
});

describe("redirectWith", () => {
  it("sets one query parameter on a same-origin path", () => {
    expect(redirectWith("/login", "verified", "1")).toBe("/login?verified=1");
    expect(redirectWith("/login?x=1", "verify_error", "invalid_token")).toBe(
      "/login?x=1&verify_error=invalid_token",
    );
  });
});
