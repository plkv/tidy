import test from "node:test";
import assert from "node:assert/strict";
import { hasProblem, problemKind } from "../shared/problems.js";

const site = (fields) => ({ health: "live", jobs: [], tags: [], ...fields });

test("a failed screenshot without a picture is a problem, by kind", () => {
  const kinds = {
    "The website address no longer exists.": "gone",
    "Screenshot unavailable: website returned HTTP 403.": "blocked",
    "The website blocked the screenshot. The previous screenshot was kept.":
      "blocked",
    "Screenshot unavailable: website returned HTTP 404.": "missing",
    "page.goto: Timeout 25000ms exceeded.": "timeout",
    "Screenshot unavailable: Browser Run returned HTTP 422.": "other",
    "Screenshot unavailable: website returned HTTP 503.": "server",
    "Screenshot unavailable: website returned HTTP 402.": "server",
    "page.goto: net::ERR_CERT_COMMON_NAME_INVALID at https://example.com":
      "certificate",
    "page.goto: net::ERR_SSL_VERSION_OR_CIPHER_MISMATCH at https://example.com":
      "certificate",
  };
  for (const [error, kind] of Object.entries(kinds)) {
    const b = site({ capture_error: error });
    assert.equal(hasProblem(b), true, error);
    assert.equal(problemKind(b), kind, error);
  }
});

test("a site with a screenshot or a capture on its way is not a problem", () => {
  const error = "Screenshot unavailable: website returned HTTP 403.";
  assert.equal(hasProblem(site({ capture_error: error, screenshot: "a.jpg" })), false);
  assert.equal(
    hasProblem(
      site({
        capture_error: error,
        jobs: [{ type: "capture", status: "queued" }],
      }),
    ),
    false,
  );
});

test("a dead site takes its kind from the check", () => {
  assert.equal(
    problemKind(
      site({
        health: "dead",
        health_error: "The website address could not be resolved.",
      }),
    ),
    "gone",
  );
  assert.equal(problemKind(site({ health: "dead", http_status: 404 })), "missing");
  assert.equal(problemKind(site({ health: "dead", http_status: 500 })), "server");
});

test("each problem gets the action that can help", async () => {
  const { siteFix } = await import("../shared/problems.js");
  const fix = (error) => siteFix(site({ capture_error: error }));
  assert.equal(siteFix(site({ screenshot: "a.jpg" })), "refresh");
  assert.equal(fix("Screenshot unavailable: website returned HTTP 403."), "tidy");
  assert.equal(fix("The website timed out while loading."), "tidy");
  assert.equal(fix("Screenshot unavailable: website returned HTTP 503."), "tidy");
  assert.equal(fix("Screenshot unavailable: website returned HTTP 404."), "none");
  assert.equal(fix("page.goto: net::ERR_CERT_DATE_INVALID at https://a.b"), "none");
  assert.equal(fix("The website address no longer exists."), "none");
});
