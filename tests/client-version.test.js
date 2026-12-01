import test from "node:test";
import assert from "node:assert/strict";
import { clientEntry, clientStyles } from "../shared/client-version.js";

test("client version detects script and stylesheet changes without matching unrelated assets", () => {
  const html =
    '<script type="module" crossorigin src="/assets/app-a.js"></script><link crossorigin rel="stylesheet" href="/assets/style-a.css"><link rel="modulepreload" href="/assets/chunk.js">';
  assert.equal(clientEntry(html), "/assets/app-a.js");
  assert.deepEqual(clientStyles(html), ["/assets/style-a.css"]);
  assert.notDeepEqual(
    clientStyles(html.replace("style-a.css", "style-b.css")),
    clientStyles(html),
  );
  assert.equal(
    clientEntry('<script type="module" src="/src/main.tsx"></script>'),
    null,
  );
});
