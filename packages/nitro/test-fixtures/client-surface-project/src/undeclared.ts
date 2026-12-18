export function scanUnauthorized() {
  return navigator.mediaDevices.getUserMedia({ video: true });
}
