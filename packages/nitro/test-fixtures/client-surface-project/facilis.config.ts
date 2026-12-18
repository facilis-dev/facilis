import { defineConfig } from "@facilis.dev/core";

export default defineConfig({
  auth: { permissions: [], roles: { user: [] }, defaultRole: "user" },
  client: {
    capabilities: [
      { kind: "camera", reason: "Scan the QR code" },
      { kind: "microphone", reason: "Record voice notes" },
    ],
  },
});
