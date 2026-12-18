import { requestClientCapability } from "@facilis.dev/core/client";

export function scan() {
  return requestClientCapability("camera", {
    reason: "Scan the QR code",
    request: () => navigator.mediaDevices.getUserMedia({ video: true }),
  });
}

export function record() {
  return requestClientCapability("microphone", {
    reason: "Record voice notes",
    request: () => navigator.mediaDevices.getUserMedia({ audio: true }),
  });
}
