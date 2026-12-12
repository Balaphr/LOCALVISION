import { handleApi, type Env } from "./cloudflare/api";

const DRIVESELF_PREFIX = "/driveself";

async function proxyDriveSelf(request: Request, env: Env): Promise<Response> {
  const incomingUrl = new URL(request.url);
  const configuredOrigin = (env.DRIVESELF_ORIGIN || "").trim();
  if (!configuredOrigin) {
    return new Response("DriveSelf origin is not configured. Set DRIVESELF_ORIGIN to a separate HTTPS origin for the service.", { status: 503 });
  }

  try {
    const origin = new URL(configuredOrigin);
    if (
      origin.protocol !== "https:" ||
      origin.username ||
      origin.password ||
      origin.pathname !== "/" ||
      origin.search ||
      origin.hash
    ) {
      return new Response("DriveSelf upstream must be a separate HTTPS origin hostname without credentials or a path.", { status: 500 });
    }
    const originHostname = origin.hostname.toLowerCase().replace(/\.$/, "");
    const publicHostname = incomingUrl.hostname.toLowerCase().replace(/\.$/, "");
    if (originHostname === publicHostname) {
      return new Response("DriveSelf upstream cannot point back to the public LocalVision hostname; configure a separate origin hostname to avoid a proxy loop.", { status: 503 });
    }

    // Preserve /driveself/... and its query, but send it to the separately hosted DriveSelf service.
    const upstreamUrl = new URL(`${incomingUrl.pathname}${incomingUrl.search}`, origin.origin);
    const headers = new Headers(request.headers);
    headers.delete("host");
    headers.set("x-forwarded-host", incomingUrl.host);
    headers.set("x-forwarded-proto", incomingUrl.protocol.slice(0, -1));

    const init: RequestInit = {
      method: request.method,
      headers,
      redirect: "follow"
    };
    if (request.method !== "GET" && request.method !== "HEAD") {
      init.body = request.body;
    }

    return await fetch(new Request(upstreamUrl, init));
  } catch (error) {
    console.error("DriveSelf upstream request failed", error);
    return new Response("DriveSelf service is unavailable. Check that its upstream server is running.", {
      status: 502,
      headers: { "content-type": "text/plain; charset=utf-8" }
    });
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === DRIVESELF_PREFIX || pathname.startsWith(`${DRIVESELF_PREFIX}/`)) {
      return proxyDriveSelf(request, env);
    }
    if (pathname === "/api" || pathname.startsWith("/api/") || pathname === "/health" || pathname === "/ready") {
      return handleApi(request, env);
    }
    return env.ASSETS!.fetch(request);
  }
};
