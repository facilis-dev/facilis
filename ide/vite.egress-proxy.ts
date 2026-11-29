// Vite dev-server bridge for the dev-only egress proxy (D-229).
//
// The IDE preview runs the generated project's "server" in the WebContainer, so its outbound
// fetch is a browser fetch and a backend without CORS headers fails. This middleware mounts
// the shared handler at the same namespace the project's adapter rewrites to, which makes the
// call same-origin during development. Only the Node IncomingMessage <-> Fetch API adaptation
// lives here; the policy is in egress-proxy/handler.mjs.

import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Plugin } from "vite";
import { EGRESS_BRIDGE_PREFIX } from "@facilis.dev/core";
import { createEgressProxy, parseOrigins } from "./egress-proxy/handler.mjs";

const MOUNT = EGRESS_BRIDGE_PREFIX;

/** The handler parses a full URL, so rebuild the one connect stripped on mount. */
function toWebRequest(req: IncomingMessage): Request {
  const host = req.headers.host ?? "127.0.0.1";
  const url = new URL(`http://${host}${MOUNT}${req.url ?? "/"}`);
  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (Array.isArray(value)) for (const item of value) headers.append(name, item);
    else headers.set(name, value);
  }

  const method = req.method ?? "GET";
  const init: RequestInit = { method, headers };
  if (method !== "GET" && method !== "HEAD") {
    init.body = Readable.toWeb(req) as RequestInit["body"];
    init.duplex = "half";
  }
  return new Request(url, init);
}

function writeWebResponse(res: ServerResponse, response: Response): void {
  res.statusCode = response.status;
  response.headers.forEach((value, name) => res.setHeader(name, value));
  if (response.body === null) {
    res.end();
    return;
  }
  const body = Readable.fromWeb(response.body);
  body.on("error", () => res.destroy());
  body.pipe(res);
}

async function handle(
  req: IncomingMessage,
  res: ServerResponse,
  proxy: { fetch: (request: Request) => Promise<Response> },
): Promise<void> {
  try {
    writeWebResponse(res, await proxy.fetch(toWebRequest(req)));
  } catch {
    // The handler already turns upstream failures into an opaque 502. This catches an
    // adaptation failure before headers are sent: from the client it is the same opaque
    // upstream answer, and it must stay silent (no URL, token or internal address).
    if (!res.headersSent) {
      res.statusCode = 502;
      res.setHeader("content-type", "text/plain");
      res.end("egress proxy: upstream request failed");
    } else {
      res.destroy();
    }
  }
}

/**
 * Mount the bridge in a dev server. A managed build with the gate disabled does not call this
 * plugin at all (see deploymentPlugin); the handler's own 404 covers every other disabled case.
 */
export function egressProxyDevPlugin(egress: {
  enabled: boolean;
  targets: readonly { id: string; origin: string }[];
}): Plugin {
  return {
    name: "facilis-egress-proxy",
    apply: "serve",
    configureServer(server) {
      // Read once, at server start: the caller allowlist is configuration, not per-request
      // state, and EGRESS_ALLOWED_ORIGINS has the same semantics as GIT_PROXY_ALLOWED_ORIGINS.
      const allowedOrigins = parseOrigins(process.env.EGRESS_ALLOWED_ORIGINS);
      const proxy = createEgressProxy({
        enabled: egress.enabled,
        targets: egress.targets,
        allowedOrigins,
        prefix: EGRESS_BRIDGE_PREFIX,
        log: (message) => server.config.logger.warn(message),
      });
      server.middlewares.use(EGRESS_BRIDGE_PREFIX, (req, res) => {
        void handle(req, res, proxy);
      });
    },
  };
}
