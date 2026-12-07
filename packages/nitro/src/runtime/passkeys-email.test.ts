import { afterEach, describe, expect, it, vi } from "vitest";

import { passkeyEmailWebhook, sendPasskeyEmail } from "./passkeys-email.ts";

const MESSAGE = { to: "user@example.com", subject: "Subject", text: "Body" };

function runtimeWith(values: Record<string, unknown>): Parameters<typeof passkeyEmailWebhook>[0] {
  return values as never;
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("passkey email webhook", () => {
  it("reads the URL and the optional bearer token from the runtime section", () => {
    expect(passkeyEmailWebhook(runtimeWith({}))).toBeNull();
    expect(
      passkeyEmailWebhook(
        runtimeWith({
          emailWebhookUrl: " https://mail.example.com/send ",
          emailWebhookToken: "s3cret",
        }),
      ),
    ).toEqual({ url: "https://mail.example.com/send", token: "s3cret" });
    expect(
      passkeyEmailWebhook(runtimeWith({ emailWebhookUrl: "https://mail.example.com/send" })),
    ).toEqual({ url: "https://mail.example.com/send", token: null });
  });

  it("posts the D-156 envelope with a bearer token", async () => {
    const fetchImpl = vi.fn(async () => new Response(null, { status: 204 }));
    await sendPasskeyEmail(
      runtimeWith({
        emailWebhookUrl: "https://mail.example.com/send",
        emailWebhookToken: "s3cret",
      }),
      MESSAGE,
      fetchImpl as unknown as typeof fetch,
    );

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://mail.example.com/send");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>)["authorization"]).toBe("Bearer s3cret");
    expect(JSON.parse(String(init.body))).toEqual(MESSAGE);
  });

  it("surfaces a refused webhook as passkey_email_failed", async () => {
    const fetchImpl = vi.fn(async () => new Response("nope", { status: 500 }));
    await expect(
      sendPasskeyEmail(
        runtimeWith({ emailWebhookUrl: "https://mail.example.com/send" }),
        MESSAGE,
        fetchImpl as unknown as typeof fetch,
      ),
    ).rejects.toMatchObject({ code: "passkey_email_failed" });
  });

  it("requires the webhook in production and tolerates it in development", async () => {
    vi.stubEnv("NODE_ENV", "production");
    await expect(sendPasskeyEmail(runtimeWith({}), MESSAGE)).rejects.toMatchObject({
      code: "passkey_misconfigured",
    });

    vi.stubEnv("NODE_ENV", "development");
    await expect(sendPasskeyEmail(runtimeWith({}), MESSAGE)).resolves.toBeUndefined();
  });
});
