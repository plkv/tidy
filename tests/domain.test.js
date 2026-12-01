import test from "node:test";
import assert from "node:assert/strict";
import {
  addMonths,
  normalizeUrl,
  healthOutcome,
  homeAddresses,
} from "../server/domain.js";
import { isPublicAddress } from "../server/network.js";

test("calendar scheduling clamps month ends and keeps leap years", () => {
  assert.equal(
    new Date(addMonths(Date.parse("2026-08-31T10:30:00Z"), 6)).toISOString(),
    "2027-02-28T10:30:00.000Z",
  );
  assert.equal(
    new Date(addMonths(Date.parse("2027-08-31T10:30:00Z"), 6)).toISOString(),
    "2028-02-29T10:30:00.000Z",
  );
  assert.equal(
    new Date(addMonths(Date.parse("2026-11-18T10:30:00Z"), 3)).toISOString(),
    "2027-02-18T10:30:00.000Z",
  );
});
test("duplicates ignore fragments and tracking parameters while preserving saved paths", () => {
  assert.equal(
    normalizeUrl("EXAMPLE.com/article?utm_source=mail&b=2&a=1#read"),
    "https://example.com/article?a=1&b=2",
  );
  for (const url of [
    "file:///etc/passwd",
    "javascript:alert(1)",
    "https://u:p@example.com",
    "http://example.com:3000",
  ])
    assert.throws(() => normalizeUrl(url));
});
test("a site is demoted only after spaced failures and recovers after a successful check", () => {
  let now = Date.parse("2026-11-18T00:00:00Z");
  const initial = { health: "live", failure_count: 0, next_check_at: now };
  const first = healthOutcome(initial, 404, now);
  assert.equal(first.health, "suspect");
  const repeated = healthOutcome(first, 404, now + 1000);
  assert.equal(repeated.failure_count, 1);
  now = first.next_check_at;
  const second = healthOutcome(first, 503, now);
  assert.equal(second.health, "suspect");
  now = second.next_check_at;
  const third = healthOutcome(second, 0, now);
  assert.equal(third.health, "dead");
  const recovered = healthOutcome(third, 200, now + 1000);
  assert.equal(recovered.health, "live");
  assert.equal(recovered.failure_count, 0);
  for (const status of [401, 403, 429])
    assert.equal(healthOutcome(initial, status, now).health, "blocked");
});
test("network policy blocks private, mapped, reserved and link-local addresses", () => {
  for (const address of [
    "127.0.0.1",
    "10.0.0.1",
    "192.168.1.1",
    "172.16.1.1",
    "169.254.169.254",
    "0.0.0.0",
    "::1",
    "::ffff:127.0.0.1",
    "fc00::1",
    "fe80::1",
    "224.0.0.1",
  ])
    assert.equal(isPublicAddress(address), false, address);
  for (const address of ["1.1.1.1", "8.8.8.8", "2606:4700:4700::1111"])
    assert.equal(isPublicAddress(address), true, address);
});

test("click IDs from mail and ad platforms are removed, page settings stay", () => {
  assert.equal(
    normalizeUrl(
      "https://www.teamtailor.com/en-us/?utm_source=ig&utm_medium=social&utm_content=link_in_bio&fbclid=PAZXh0bgNhZW0C",
    ),
    "https://www.teamtailor.com/en-us/",
  );
  assert.equal(
    normalizeUrl(
      "https://site.com/?s=chairs&_hsenc=abc&_hsmi=1&yclid=2&ysclid=9&twclid=3&ttclid=4&li_fat_id=5&trk=feed&lang=de&sort=price",
    ),
    "https://site.com/?lang=de&s=chairs&sort=price",
  );
});

test("referral cleanup preserves functional query parameters and playback position", () => {
  assert.equal(
    normalizeUrl(
      "https://example.com/shop?ref=a1.gallery&via=news&aff=123&utm_source=ig&campaign_id=42&ad_id=8&page=2&q=chair&product=55&offer_code=save10",
    ),
    "https://example.com/shop?offer_code=save10&page=2&product=55&q=chair",
  );
  assert.equal(
    normalizeUrl(
      "https://youtube.com/watch?v=abc&t=90&si=tracker&feature=share",
    ),
    "https://youtube.com/watch?t=90&v=abc",
  );
  assert.equal(
    normalizeUrl("https://github.com/org/repo?ref=feature"),
    "https://github.com/org/repo?ref=feature",
  );
  assert.equal(
    normalizeUrl(
      "https://example.com/colors?mode=lch&colors=abcdef&steps=12&source=database",
    ),
    "https://example.com/colors?colors=abcdef&mode=lch&source=database&steps=12",
  );
});

test("saved client-side routes and configuration hashes survive cleanup", () => {
  assert.equal(
    normalizeUrl("https://example.com/?ref=a1.gallery#!/tab/2"),
    "https://example.com/#!/tab/2",
  );
  assert.equal(
    normalizeUrl("https://example.com/#/project/886"),
    "https://example.com/#/project/886",
  );
  assert.equal(
    normalizeUrl("https://example.com/#page/24"),
    "https://example.com/#page/24",
  );
});

test("an address with no DNS record is unavailable after one check", () => {
  const now = Date.parse("2026-11-26T12:00:00Z");
  const outcome = healthOutcome(
    { health: "live", failure_count: 0, next_check_at: 0 },
    0,
    now,
    "The website address could not be resolved.",
  );
  assert.equal(outcome.health, "dead");
  assert.equal(outcome.next_check_at, now + 7 * 86400000);
  assert.equal(
    healthOutcome(
      { health: "live", failure_count: 0, next_check_at: 0 },
      0,
      now,
      "The screenshot timed out.",
    ).health,
    "suspect",
  );
});

test("a homepage is found under www and a language path", () => {
  const found = homeAddresses("https://www.rijksmuseum.nl/en");
  assert.ok(found.includes("https://rijksmuseum.nl/"));
  assert.ok(found.includes("https://www.rijksmuseum.nl/en"));
  assert.deepEqual(homeAddresses("https://example.com/blog/a-post"), [
    "https://example.com/blog/a-post",
  ]);
});
