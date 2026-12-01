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
function login(password, origin = base) {
  return new Request(base + "/login", {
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
  for (const path of [
    "/favicon.svg",
    "/favicon-light.png",
    "/favicon-dark.png",
    "/apple-touch-icon.png",
  ])
    assert.equal(
      (await passwordAuth(new Request(base + path), env)).status,
      200,
      path,
    );
  for (const path of ["/favicon.svg.jpg", "/previews/favicon.png", "/icons/x.png"])
    assert.notEqual(
      (await passwordAuth(new Request(base + path), env)).status,
      200,
      path,
    );
});
