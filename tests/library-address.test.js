import test from "node:test";
import assert from "node:assert/strict";
import {
  readLibraryAddress,
  writeLibraryAddress,
} from "../shared/library-address.js";

const empty = {
  filter: "all",
  problem: "",
  siteType: "",
  pageType: "",
  tag: "",
  font: "",
  color: "",
  query: "",
  sort: "newest",
};

test("the default view has a bare address", () => {
  assert.deepEqual(readLibraryAddress(""), empty);
  assert.equal(writeLibraryAddress("", empty), "");
});

test("filters, search and order survive a round trip", () => {
  const view = {
    ...empty,
    siteType: "landing",
    pageType: "pricing",
    tag: "AI & ML",
    font: "Inter Display",
    color: "blue",
    query: "dark  hero",
    sort: "name-desc",
  };
  const search = writeLibraryAddress("", view);
  assert.match(search, /category=landing/);
  assert.match(search, /tag=AI\+%26\+ML/);
  assert.deepEqual(readLibraryAddress(search), view);
});

test("a problem kind is kept only inside Unavailable", () => {
  const dead = { ...empty, filter: "dead", problem: "timeout" };
  assert.equal(writeLibraryAddress("", dead), "?show=dead&problem=timeout");
  assert.deepEqual(readLibraryAddress("?show=dead&problem=timeout"), dead);
  assert.equal(readLibraryAddress("?problem=timeout").problem, "");
});

test("unknown views and orders fall back to the defaults", () => {
  const state = readLibraryAddress("?show=secret&sort=random&font=%20%20");
  assert.equal(state.filter, "all");
  assert.equal(state.sort, "newest");
  assert.equal(state.font, "");
});

test("other parameters are kept and cleared filters leave the address", () => {
  const search = writeLibraryAddress("?bookmark=b1&tag=old&sort=oldest", {
    ...empty,
    color: "red",
  });
  assert.equal(search, "?bookmark=b1&color=red");
});
