// DriveSelf proxy Worker — proxies ONLY /driveself* to the DriveSelf origin.
// The localvision Worker (balasoftware.in/*) and swiftdesk-proxy are untouched.
// DriveSelf is HTTP-only (no WebSocket) — plain fetch proxy + Range streaming.
// Tunnel: drive-origin.balasoftware.in -> http://127.0.0.1:3046 (cloudflared
// ingress config ~/.cloudflared/config-driveself.yml, tunnel driveself-tunnel).

export interface DriveEnv {
  /** Origin hostname running DriveSelf Express on 127.0.0.1:3046, e.g. "https://drive-origin.balasoftware.in" */
  DRIVSELF_ORIGIN?: string;
  DRIVESELF_ORIGIN?: string;
}

const ORIGIN_FALLBACK = "https://drive-origin.balasoftware.in";

function targetUrl(request: Request, originBase: string): URL {
  const incoming = new URL(request.url);
  const base = new URL(originBase);
  base.pathname = incoming.pathname;
  base.search = incoming.search;
  return base;
}

export default {
  async fetch(request: Request, env: DriveEnv): Promise<Response> {
    const { pathname } = new URL(request.url);
    const isDrive = pathname === "/driveself" || pathname.startsWith("/driveself/");
    if (!isDrive) {
      return new Response("Not Found", { status: 404 });
    }
    if (pathname === "/driveself") {
      const url = new URL(request.url);
      url.pathname = "/driveself/";
      return Response.redirect(url.toString(), 301);
    }

    const origin = (env.DRIVESELF_ORIGIN || env.DRIVSELF_ORIGIN || ORIGIN_FALLBACK).replace(/\/+$/, "");
    const target = targetUrl(request, origin);

    const headers = new Headers(request.headers);
    headers.set("X-Forwarded-Host", new URL(request.url).host);
    headers.set("X-Forwarded-Proto", "https");
    headers.delete("host");
    // NOTE: Range / If-Range headers are preserved untouched — DriveSelf
    // streams video with HTTP 206 Partial Content through this proxy.

    const init: RequestInit & { duplex?: string } = {
      method: request.method,
      headers,
      redirect: "manual",
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
      (init as any).duplex = "half";
    }

    let upstream: Response;
    try {
      upstream = await fetch(target.toString(), init);
    } catch (err) {
      return new Response(`DriveSelf origin unreachable: ${(err as Error).message}`, {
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