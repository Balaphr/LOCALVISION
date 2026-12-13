// SwiftDesk proxy Worker — proxies ONLY /swiftdesk* to your VPS origin.
// The localvision Worker (balasoftware.in/*) is never touched by this file.
// Deploy guide: swiftdesk/CLOUDFLARE_GUIDE_TANGLISH.md

export interface SwEnv {
  /** VPS origin that runs SwiftDesk Express on 127.0.0.1:3045 behind Nginx, e.g. "https://desk-origin.balasoftware.in" */
  SWIFTDESK_ORIGIN?: string;
}

const ORIGIN_FALLBACK = "https://desk-origin.balasoftware.in";

function targetUrl(request: Request, originBase: string): URL {
  const incoming = new URL(request.url);
  const base = new URL(originBase);
  // Preserve the full /swiftdesk/... path — the VPS Nginx snippet expects it.
  base.pathname = incoming.pathname;
  base.search = incoming.search;
  return base;
}

export default {
  async fetch(request: Request, env: SwEnv): Promise<Response> {
    const { pathname } = new URL(request.url);
    const isSwiftdesk = pathname === "/swiftdesk" || pathname.startsWith("/swiftdesk/");
    if (!isSwiftdesk) {
      // Belt-and-braces: this Worker must never serve the camera app.
      return new Response("Not Found", { status: 404 });
    }
    if (pathname === "/swiftdesk") {
      const url = new URL(request.url);
      url.pathname = "/swiftdesk/";
      return Response.redirect(url.toString(), 301);
    }

    // WebSocket upgrades must NEVER be proxied via Worker fetch() (error 1101).
    // /swiftdesk/ws is routed direct-to-origin by Cloudflare route specificity:
    // balasoftware.in/swiftdesk/ws → Tunnel ingress (desk-origin → 127.0.0.1:3045).
    // If it ever reaches here, fail fast with a clear message instead of 500.
    const upgrade = (request.headers.get("upgrade") || "").toLowerCase();
    if (pathname === "/swiftdesk/ws" || upgrade.includes("websocket")) {
      return new Response(
        "WebSocket relay is served direct-to-origin (bypassing this Worker). " +
          "Check the balasoftware.in/swiftdesk/ws route → Tunnel ingress, or open https://desk-origin.balasoftware.in/swiftdesk/",
        { status: 426, headers: { "content-type": "text/plain; charset=utf-8" } },
      );
    }

    const origin = (env.SWIFTDESK_ORIGIN || ORIGIN_FALLBACK).replace(/\/+$/, "");
    const target = targetUrl(request, origin);

    const headers = new Headers(request.headers);
    headers.set("X-Forwarded-Host", new URL(request.url).host);
    headers.set("X-Forwarded-Proto", "https");
    headers.delete("host");
    headers.delete("connection");
    headers.delete("upgrade");

    const init: RequestInit & { duplex?: string } = {
      method: request.method,
      headers,
      redirect: "manual",
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
      // Required by undici/fetch for streaming request bodies (large uploads).
      (init as any).duplex = "half";
    }

    // WebSocket upgrade + HTTP both flow through fetch(); Cloudflare passes
    // the Upgrade through to the origin. No buffering = live relay works.
    let upstream: Response;
    try {
      upstream = await fetch(target.toString(), init);
    } catch (err) {
      return new Response(`SwiftDesk origin unreachable: ${(err as Error).message}`, {
        status: 502,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }

    const respHeaders = new Headers(upstream.headers);
    respHeaders.delete("content-length");
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: respHeaders,
    });
  },
};