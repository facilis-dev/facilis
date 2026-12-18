/**
 * Normalize a preview iframe/route source into the framework endpoint base.
 *
 * The preview URL carries the kernel token in its query and may end in a route or a slash;
 * none of that belongs in the endpoint path. An empty source yields "" so callers can keep
 * using a root-relative path.
 */
export function previewBaseUrl(previewSrc: string): string {
  const url = previewSrc.trim();
  const cut = url.search(/[?#]/);
  return (cut === -1 ? url : url.slice(0, cut)).replace(/\/+$/, "");
}
