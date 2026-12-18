import { afterEach, describe, expect, it, vi } from "vitest";

import {
  CLIENT_CAPABILITY_KINDS,
  ClientCapabilityError,
  getClientCapabilityState,
  isFacilisClientCapabilityOutcome,
  observeClientCapabilityOutcomes,
  requestClientCapability,
} from "./index-client.ts";
import type {
  ClientCapabilityKind,
  ClientCapabilityOutcome,
  ClientCapabilityReport,
} from "./index-client.ts";

const REASON = "Scan the QR code in the asset form";
const stops: Array<() => void> = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
  vi.unstubAllGlobals();
});

function stubNavigator(value: unknown): void {
  vi.stubGlobal("navigator", value);
}

function stubNotification(value: unknown): void {
  vi.stubGlobal("Notification", value);
}

function collectReports(): { reports: ClientCapabilityReport[]; stop: () => void } {
  const reports: ClientCapabilityReport[] = [];
  const stop = observeClientCapabilityOutcomes((report) => reports.push(report));
  stops.push(stop);
  return { reports, stop };
}

function expectSingleReport(
  reports: ClientCapabilityReport[],
  kind: ClientCapabilityKind,
  outcome: ClientCapabilityOutcome,
): void {
  expect(reports).toHaveLength(1);
  const report = reports[0];
  expect(report).toMatchObject({ kind, outcome, reason: REASON });
  expect(isFacilisClientCapabilityOutcome(report)).toBe(true);
  const at = report?.at ?? "";
  expect(new Date(at).toISOString()).toBe(at);
}

function thrownBy(call: () => unknown): unknown {
  try {
    call();
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to throw");
}

function stubApiFor(kind: ClientCapabilityKind): void {
  switch (kind) {
    case "camera":
    case "microphone":
      stubNavigator({ mediaDevices: { getUserMedia: vi.fn() } });
      break;
    case "geolocation":
      stubNavigator({ geolocation: { getCurrentPosition: vi.fn() } });
      break;
    case "notifications":
      stubNotification({ requestPermission: vi.fn() });
      break;
    case "clipboard-read":
      stubNavigator({ clipboard: { readText: vi.fn() } });
      break;
    case "clipboard-write":
      stubNavigator({ clipboard: { writeText: vi.fn() } });
      break;
  }
}

describe("client capability vocabulary (D-20261206)", () => {
  it("is the closed v1 set", () => {
    expect(CLIENT_CAPABILITY_KINDS).toEqual([
      "camera",
      "microphone",
      "geolocation",
      "notifications",
      "clipboard-read",
      "clipboard-write",
    ]);
  });

  it("imports cleanly in Node without browser globals", async () => {
    stubNavigator(undefined);
    stubNotification(undefined);
    expect(typeof requestClientCapability).toBe("function");
    expect(typeof observeClientCapabilityOutcomes).toBe("function");
    await expect(getClientCapabilityState("camera")).resolves.toBe("unsupported");
  });
});

describe("requestClientCapability", () => {
  it("grants camera and microphone with the requested stream", async () => {
    const stream = { id: "stream" } as unknown as MediaStream;
    const getUserMedia = vi.fn(async () => stream);
    stubNavigator({ mediaDevices: { getUserMedia } });
    const { reports } = collectReports();

    const camera = await requestClientCapability("camera", {
      reason: REASON,
      request: () => navigator.mediaDevices.getUserMedia({ video: true }),
    });
    const microphone = await requestClientCapability("microphone", {
      reason: REASON,
      request: () => navigator.mediaDevices.getUserMedia({ audio: true }),
    });

    expect(camera).toEqual({ outcome: "granted", value: stream });
    expect(microphone).toEqual({ outcome: "granted", value: stream });
    expect(getUserMedia).toHaveBeenCalledTimes(2);
    expect(reports).toHaveLength(2);
    expect(reports[0]).toMatchObject({ kind: "camera", outcome: "granted", reason: REASON });
    expect(reports[1]).toMatchObject({ kind: "microphone", outcome: "granted", reason: REASON });
  });

  it("grants geolocation with the position", async () => {
    const position = {
      coords: { latitude: 51.5, longitude: -0.12 },
    } as unknown as GeolocationPosition;
    const getCurrentPosition = vi.fn((success: PositionCallback) => success(position));
    stubNavigator({ geolocation: { getCurrentPosition } });
    const { reports } = collectReports();

    const result = await requestClientCapability("geolocation", {
      reason: REASON,
      request: () =>
        new Promise<GeolocationPosition>((resolve) =>
          navigator.geolocation.getCurrentPosition(resolve),
        ),
    });

    expect(result).toEqual({ outcome: "granted", value: position });
    expectSingleReport(reports, "geolocation", "granted");
  });

  it("grants notifications with the permission string", async () => {
    stubNotification({ requestPermission: vi.fn(async () => "granted") });
    const { reports } = collectReports();

    const result = await requestClientCapability<NotificationPermission>("notifications", {
      reason: REASON,
      request: () => Notification.requestPermission(),
    });

    expect(result).toEqual({ outcome: "granted", value: "granted" });
    expectSingleReport(reports, "notifications", "granted");
  });

  it("grants clipboard-read with the text", async () => {
    stubNavigator({ clipboard: { readText: vi.fn(async () => "copied") } });
    const { reports } = collectReports();

    const result = await requestClientCapability("clipboard-read", {
      reason: REASON,
      request: () => navigator.clipboard.readText(),
    });

    expect(result).toEqual({ outcome: "granted", value: "copied" });
    expectSingleReport(reports, "clipboard-read", "granted");
  });

  it("grants clipboard-write with the void result", async () => {
    const writeText = vi.fn(async () => undefined);
    stubNavigator({ clipboard: { writeText } });
    const { reports } = collectReports();

    const result = await requestClientCapability("clipboard-write", {
      reason: REASON,
      request: () => navigator.clipboard.writeText("copied"),
    });

    expect(result).toEqual({ outcome: "granted", value: undefined });
    expect(writeText).toHaveBeenCalledWith("copied");
    expectSingleReport(reports, "clipboard-write", "granted");
  });

  it.each(CLIENT_CAPABILITY_KINDS)(
    "resolves unsupported for %s when the API is absent without calling request",
    async (kind) => {
      stubNavigator({});
      stubNotification(undefined);
      const request = vi.fn(async () => "value");
      const { reports } = collectReports();

      const result = await requestClientCapability(kind, { reason: REASON, request });

      expect(result).toEqual({ outcome: "unsupported" });
      expect(request).not.toHaveBeenCalled();
      expectSingleReport(reports, kind, "unsupported");
    },
  );

  it.each(["camera", "microphone", "clipboard-read", "clipboard-write"] as const)(
    "maps a NotAllowedError for %s to denied",
    async (kind) => {
      stubApiFor(kind);
      const error = new DOMException("Permission denied", "NotAllowedError");
      const { reports } = collectReports();

      const result = await requestClientCapability(kind, {
        reason: REASON,
        request: () => Promise.reject(error),
      });

      expect(result).toEqual({ outcome: "denied" });
      expectSingleReport(reports, kind, "denied");
    },
  );

  it("maps a geolocation PERMISSION_DENIED to denied", async () => {
    stubApiFor("geolocation");
    const error = Object.assign(new Error("User denied geolocation"), {
      name: "GeolocationPositionError",
      code: 1,
    });
    const { reports } = collectReports();

    const result = await requestClientCapability("geolocation", {
      reason: REASON,
      request: () => Promise.reject(error),
    });

    expect(result).toEqual({ outcome: "denied" });
    expectSingleReport(reports, "geolocation", "denied");
  });

  it("maps a denied Notification.requestPermission to denied", async () => {
    stubApiFor("notifications");
    const { reports } = collectReports();

    const result = await requestClientCapability<NotificationPermission>("notifications", {
      reason: REASON,
      request: () => Promise.resolve<NotificationPermission>("denied"),
    });

    expect(result).toEqual({ outcome: "denied" });
    expectSingleReport(reports, "notifications", "denied");
  });

  it("maps a dismissed Notification prompt to dismissed", async () => {
    stubApiFor("notifications");
    const { reports } = collectReports();

    const result = await requestClientCapability<NotificationPermission>("notifications", {
      reason: REASON,
      request: () => Promise.resolve<NotificationPermission>("default"),
    });

    expect(result).toEqual({ outcome: "dismissed" });
    expectSingleReport(reports, "notifications", "dismissed");
  });

  it("maps a synchronous permission error to denied", async () => {
    stubApiFor("clipboard-write");
    const { reports } = collectReports();

    const result = await requestClientCapability("clipboard-write", {
      reason: REASON,
      request: () => {
        throw new DOMException("Blocked by Permissions Policy", "NotAllowedError");
      },
    });

    expect(result).toEqual({ outcome: "denied" });
    expectSingleReport(reports, "clipboard-write", "denied");
  });

  it("rejects with the original browser error and records no outcome on technical failure", async () => {
    stubApiFor("camera");
    const error = new DOMException("Requested device not found", "NotFoundError");
    const { reports } = collectReports();

    await expect(
      requestClientCapability("camera", {
        reason: REASON,
        request: () => Promise.reject(error),
      }),
    ).rejects.toBe(error);
    expect(reports).toEqual([]);
  });

  it.each(["", "   ", "\t\n"])(
    "throws client_capability_reason_missing for reason %j",
    (reason) => {
      const request = vi.fn(async () => "value");
      const error = thrownBy(() => requestClientCapability("camera", { reason, request }));

      expect(error).toBeInstanceOf(ClientCapabilityError);
      expect((error as ClientCapabilityError).code).toBe("client_capability_reason_missing");
      expect(request).not.toHaveBeenCalled();
    },
  );

  it("throws client_capability_unsupported for a kind outside v1", () => {
    const error = thrownBy(() =>
      requestClientCapability("usb" as ClientCapabilityKind, {
        reason: REASON,
        request: async () => "value",
      }),
    );

    expect(error).toBeInstanceOf(ClientCapabilityError);
    expect((error as ClientCapabilityError).code).toBe("client_capability_unsupported");
  });

  it("throws client_capability_failed when request is missing", () => {
    const error = thrownBy(() =>
      requestClientCapability("camera", {
        reason: REASON,
        request: null as unknown as () => Promise<void>,
      }),
    );

    expect(error).toBeInstanceOf(ClientCapabilityError);
    expect((error as ClientCapabilityError).code).toBe("client_capability_failed");
  });
});

describe("getClientCapabilityState", () => {
  it.each(["granted", "denied", "prompt"] as const)(
    "maps the %s PermissionState",
    async (state) => {
      const query = vi.fn(async () => ({ state }));
      stubNavigator({ permissions: { query } });

      await expect(getClientCapabilityState("geolocation")).resolves.toBe(state);
      expect(query).toHaveBeenCalledWith({ name: "geolocation" });
    },
  );

  it("returns unsupported when navigator.permissions is absent", async () => {
    stubNavigator({});
    await expect(getClientCapabilityState("camera")).resolves.toBe("unsupported");
  });

  it("returns unsupported when navigator is absent", async () => {
    stubNavigator(undefined);
    await expect(getClientCapabilityState("camera")).resolves.toBe("unsupported");
  });

  it("returns unsupported when the permission query throws", async () => {
    stubNavigator({
      permissions: {
        query: vi.fn(async () => {
          throw new TypeError("unsupported permission name");
        }),
      },
    });
    await expect(getClientCapabilityState("notifications")).resolves.toBe("unsupported");
  });
});

describe("client capability outcomes", () => {
  it("delivers once per request to each subscriber and stops after unsubscribe", async () => {
    stubApiFor("camera");
    const first: ClientCapabilityReport[] = [];
    const second: ClientCapabilityReport[] = [];
    const stopFirst = observeClientCapabilityOutcomes((report) => first.push(report));
    const stopSecond = observeClientCapabilityOutcomes((report) => second.push(report));
    stops.push(stopFirst, stopSecond);

    await requestClientCapability("camera", { reason: REASON, request: async () => "stream" });
    stopFirst();
    await requestClientCapability("camera", { reason: REASON, request: async () => "stream" });

    expect(first).toHaveLength(1);
    expect(second).toHaveLength(2);
  });

  it("rejects forged and cloned outcome objects", async () => {
    stubApiFor("camera");
    const { reports } = collectReports();
    await requestClientCapability("camera", { reason: REASON, request: async () => "stream" });
    const real = reports[0];
    if (real === undefined) throw new Error("expected one emitted report");

    expect(isFacilisClientCapabilityOutcome(real)).toBe(true);
    expect(isFacilisClientCapabilityOutcome({ ...real })).toBe(false);
    expect(
      isFacilisClientCapabilityOutcome({
        kind: "camera",
        outcome: "granted",
        reason: REASON,
        at: new Date().toISOString(),
      }),
    ).toBe(false);
    expect(isFacilisClientCapabilityOutcome(null)).toBe(false);
    expect(isFacilisClientCapabilityOutcome("granted")).toBe(false);
  });

  it("keeps the request successful when a subscriber throws", async () => {
    stubApiFor("camera");
    const stop = observeClientCapabilityOutcomes(() => {
      throw new Error("broken subscriber");
    });
    stops.push(stop);

    const result = await requestClientCapability("camera", {
      reason: REASON,
      request: async () => "stream",
    });

    expect(result).toEqual({ outcome: "granted", value: "stream" });
  });
});
