import test from "node:test";
import assert from "node:assert/strict";
import { passwordAuth } from "../cloud/password-auth.js";
const base = "https://library.example.com";
const env = {
  SITE_PASSWORD: "test-password",
  SESSION_SECRET: "a".repeat(64),
  LOGIN_LIMIT: { limit: async () => ({ success: true }) },
  ASSETS: {
    fetch: async () =>
      new Response('<link rel="stylesheet" href="/assets/index-test.css">'),
  },
};
function login(password, origin = base, path = "/login") {
  return new Request(base + path, {
    method: "POST",
    headers: { origin, "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ password }),
  });
}
test("password gate protects data and images and issues a verified secure session", async () => {
  assert.equal(
    (await passwordAuth(new Request(base + "/api/bookmarks"), env)).status,
    401,
  );
  assert.equal(
    (await passwordAuth(new Request(base + "/screenshots/test.jpg"), env))
      .status,
    401,
  );
  assert.equal((await passwordAuth(new Request(base), env)).status, 303);
  assert.equal((await passwordAuth(login("wrong"), env)).status, 401);
  assert.equal(
    (await passwordAuth(login("test-password", "https://evil.example"), env))
      .status,
    403,
  );
  const result = await passwordAuth(login("test-password"), env);
  assert.equal(result.status, 303);
  const cookie = result.headers.get("set-cookie");
  assert.match(cookie, /Secure; HttpOnly; SameSite=Strict/);
  assert.equal(
    await passwordAuth(
      new Request(base + "/api/bookmarks", { headers: { cookie } }),
      env,
    ),
    null,
  );
  assert.equal(
    (
      await passwordAuth(
        new Request(base + "/api/bookmarks", {
          headers: { cookie: cookie.replace("ey", "xx") },
        }),
        env,
      )
    ).status,
    401,
  );
  assert.equal(
    (
      await passwordAuth(login("test-password"), {
        ...env,
        LOGIN_LIMIT: { limit: async () => ({ success: false }) },
      })
    ).status,
    429,
  );
  const html = await (
    await passwordAuth(new Request(base + "/login"), env)
  ).text();
  assert.match(html, /type="password"/);
  assert.match(html, /password-toggle/);
  assert.ok(!html.includes(env.SITE_PASSWORD));
});

test("login pages preserve same-origin form POST provenance", async () => {
  const page = await passwordAuth(new Request(base + "/login"), env);
  assert.equal(page.headers.get("referrer-policy"), "same-origin");
});

test("tab and home screen icons are public, other images are not", async () => {
  // The login page's own policy must let the tab load the favicon.
  const page = await passwordAuth(new Request(base + "/login"), env);
  assert.match(page.headers.get("content-security-policy"), /img-src 'self'/);
  for (const path of [
    "/favicon.svg",
    "/favicon-light.png",
    "/favicon-dark.png",
    "/apple-touch-icon.png",
    // A shared selection opens in the app itself.
    "/assets/index-abc123.js",
    "/assets/icons-abc123.svg",
  ])
    assert.equal(
      (await passwordAuth(new Request(base + path), env)).status,
      200,
      path,
    );
  for (const path of [
    "/favicon.svg.jpg",
    "/previews/favicon.png",
    "/icons/x.png",
    "/assets/../api/bookmarks.js",
    "/screenshots/x.js",
  ])
    assert.notEqual(
      (await passwordAuth(new Request(base + path), env)).status,
      200,
      path,
    );
});

test("login returns the visitor to the address they opened", async () => {
  const opened = await passwordAuth(
    new Request(base + "/?category=landing&tag=AI"),
    env,
  );
  assert.equal(opened.status, 303);
  const page = opened.headers.get("location");
  assert.equal(page, "/login?next=%2F%3Fcategory%3Dlanding%26tag%3DAI");
  const html = await (await passwordAuth(new Request(base + page), env)).text();
  assert.match(
    html,
    /action="\/login\?next=%2F%3Fcategory%3Dlanding%26tag%3DAI"/,
  );
  const result = await passwordAuth(login("test-password", base, page), env);
  assert.equal(result.headers.get("location"), "/?category=landing&tag=AI");
  // A failed attempt keeps the address in the form.
  const wrong = await passwordAuth(login("wrong", base, page), env);
  assert.match(await wrong.text(), /next=%2F%3Fcategory/);
  // The home page needs no return address.
  assert.equal(
    (await passwordAuth(new Request(base + "/"), env)).headers.get("location"),
    "/login",
  );
});

test("login never sends the visitor to another site", async () => {
  for (const next of [
    "//evil.example/x",
    "/\\evil.example",
    "https://evil.example/",
    "javascript:alert(1)",
    "/login",
  ]) {
    const result = await passwordAuth(
      login("test-password", base, "/login?next=" + encodeURIComponent(next)),
      env,
    );
    assert.equal(result.headers.get("location"), "/", next);
  }
});

test("a link from another site reloads once to bring the session cookie", async () => {
  const navigate = (site) =>
    new Request(base + "/?color=red", {
      headers: { "sec-fetch-mode": "navigate", "sec-fetch-site": site },
    });
  const relay = await passwordAuth(navigate("cross-site"), env);
  assert.equal(relay.status, 200);
  assert.match(
    await relay.text(),
    /<meta http-equiv="refresh" content="0;url=\/\?color=red">/,
  );
  assert.equal(relay.headers.get("content-security-policy"), "default-src 'none'");
  // Back on this site without a session, the visitor goes to the login page.
  assert.equal(
    (await passwordAuth(navigate("same-origin"), env)).headers.get("location"),
    "/login?next=%2F%3Fcolor%3Dred",
  );
});
