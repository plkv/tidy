import { SignJWT, jwtVerify } from "jose";
import { authCopy } from "../shared/auth-copy.js";
const cookieName = "__Host-library";
const duration = 7 * 86400;
const encoder = new TextEncoder();
const headers = {
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "referrer-policy": "no-referrer",
};
// Where the visitor was going, as a path on this site; anything else is home.
function returnPath(value, origin) {
  if (!value || value.length > 2048) return "/";
  try {
    const url = new URL(value, origin);
    if (url.origin !== origin || url.pathname === "/login") return "/";
    return url.pathname + url.search + url.hash;
  } catch {
    return "/";
  }
}
const attribute = (value) =>
  value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
async function loginPage(request, env, error = "", status = 200, next = "/") {
  const index = await env.ASSETS.fetch(
    new Request(new URL("/index.html", request.url)),
  );
  const html = await index.text();
  const css = html.match(/href="(\/assets\/[^"<>]+\.css)"/)?.[1];
  if (!css) return new Response("Build unavailable.", { status: 503, headers });
  return new Response(
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>${authCopy.title}</title><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="icon" href="/favicon-light.png" type="image/png" media="(prefers-color-scheme: light)"><link rel="icon" href="/favicon-dark.png" type="image/png" media="(prefers-color-scheme: dark)"><link rel="apple-touch-icon" href="/apple-touch-icon.png"><link rel="stylesheet" href="${css}"></head><body><main class="login-page"><form class="login-panel" action="${attribute(next === "/" ? "/login" : `/login?next=${encodeURIComponent(next)}`)}" method="post"><h1>${authCopy.heading}</h1><label for="password">${authCopy.password}</label><div class="password-field"><input class="input" id="password" name="password" type="password" autocomplete="current-password" required maxlength="256"><button class="password-toggle" type="button" aria-controls="password" aria-pressed="false" data-show="${authCopy.show}" data-hide="${authCopy.hide}">${authCopy.show}</button></div>${error ? `<p role="alert">${error}</p>` : ""}<button class="button button-primary" type="submit">${authCopy.open}</button></form></main><script src="/login.js" defer></script></body></html>`,
    {
      status,
      headers: {
        ...headers,
        "content-type": "text/html; charset=utf-8",
        "referrer-policy": "same-origin",
        "content-security-policy":
          // img-src lets the tab show the site's own favicon.
          "default-src 'none'; img-src 'self'; style-src 'self'; script-src 'self'; font-src 'self'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'",
      },
    },
  );
}
export async function passwordAuth(request, env) {
  if (!env.SITE_PASSWORD || !env.SESSION_SECRET)
    return new Response("Private access has not been configured.", {
      status: 503,
      headers,
    });
  const url = new URL(request.url);
  // Only built assets are exempt. Library data always requires a session.
  if (
    (request.method === "GET" || request.method === "HEAD") &&
    // The app's own code, styles, fonts and icons are public too: a shared
    // selection opens in the same app without the password.
    (/^\/assets\/[\w.-]+\.(?:css|woff2?|js|svg)$/.test(url.pathname) ||
      url.pathname === "/login.js" ||
      // The tab and home screen icons show on the login page too.
      /^\/(?:favicon(?:-light|-dark)?\.(?:svg|png)|apple-touch-icon\.png)$/.test(
        url.pathname,
      ))
  )
    return env.ASSETS.fetch(request);
  if (url.pathname === "/login") {
    // The login form carries the address to return to in its own action.
    const next = returnPath(url.searchParams.get("next"), url.origin);
    if (request.method === "GET") return loginPage(request, env, "", 200, next);
    if (request.method !== "POST")
      return new Response(null, { status: 405, headers });
    if (request.headers.get("origin") !== url.origin)
      return new Response("Invalid origin.", { status: 403, headers });
    if (
      !env.LOGIN_LIMIT ||
      !(
        await env.LOGIN_LIMIT.limit({
          key: request.headers.get("cf-connecting-ip") || "unknown",
        })
      ).success
    )
      return loginPage(request, env, authCopy.limited, 429, next);
    if (Number(request.headers.get("content-length") || 0) > 1024)
      return new Response(null, { status: 413, headers });
    const reader = request.body?.getReader();
    let text = "",
      size = 0;
    if (!reader) return new Response(null, { status: 400, headers });
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > 1024) {
        await reader.cancel();
        return new Response(null, { status: 413, headers });
      }
      text += new TextDecoder().decode(value);
    }
    const password = new URLSearchParams(text).get("password") || "";
    const a = new Uint8Array(
      await crypto.subtle.digest("SHA-256", encoder.encode(password)),
    );
    const b = new Uint8Array(
      await crypto.subtle.digest("SHA-256", encoder.encode(env.SITE_PASSWORD)),
    );
    let mismatch = 0;
    for (let i = 0; i < a.length; i++) mismatch |= a[i] ^ b[i];
    if (mismatch)
      return loginPage(request, env, authCopy.incorrect, 401, next);
    const token = await new SignJWT({ scope: "library" })
      .setProtectedHeader({ alg: "HS256" })
      .setIssuer(url.origin)
      .setAudience("bookmark-library")
      .setIssuedAt()
      .setExpirationTime(`${duration}s`)
      .sign(encoder.encode(env.SESSION_SECRET));
    return new Response(null, {
      status: 303,
      headers: {
        ...headers,
        location: next,
        "set-cookie": `${cookieName}=${token}; Path=/; Max-Age=${duration}; Secure; HttpOnly; SameSite=Strict`,
      },
    });
  }
  const token = request.headers
    .get("cookie")
    ?.split(";")
    .map((v) => v.trim())
    .find((v) => v.startsWith(cookieName + "="))
    ?.slice(cookieName.length + 1);
  if (token)
    try {
      const { payload } = await jwtVerify(
        token,
        encoder.encode(env.SESSION_SECRET),
        {
          algorithms: ["HS256"],
          issuer: url.origin,
          audience: "bookmark-library",
        },
      );
      if (payload.scope === "library") return null;
    } catch {}
  if (
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/screenshots/")
  )
    return Response.json(
      { error: authCopy.required },
      { status: 401, headers },
    );
  // The session cookie is SameSite=Strict, so a link followed from another
  // site (mail, chat) arrives without it. The page reloads itself once, now
  // from this site, and the cookie comes along if there is one.
  const page = url.pathname + url.search;
  if (
    request.method === "GET" &&
    request.headers.get("sec-fetch-mode") === "navigate" &&
    request.headers.get("sec-fetch-site") === "cross-site"
  )
    return new Response(
      `<!doctype html><meta http-equiv="refresh" content="0;url=${attribute(page)}">`,
      {
        headers: {
          ...headers,
          "content-type": "text/html; charset=utf-8",
          "content-security-policy": "default-src 'none'",
        },
      },
    );
  // The login page sends the visitor back to the address they opened.
  return new Response(null, {
    status: 303,
    headers: {
      ...headers,
      location:
        page === "/" ? "/login" : `/login?next=${encodeURIComponent(page)}`,
    },
  });
}
