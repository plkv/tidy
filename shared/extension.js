// The browser extension's ID is fixed by the public key in extension/manifest.json.
// Its requests carry this origin and the owner's session cookie. It may look up
// one page, add a site, edit a site's fields, give it the picture of the page
// it took and give a tag an icon, and nothing else.
export const extensionId = "jiemkidbbpineoeioeccgigjiciccibm";
export const extensionOrigin = `chrome-extension://${extensionId}`;
const allowed = [
  ["POST", /^\/api\/bookmarks$/],
  ["GET", /^\/api\/extension\/lookup$/],
  ["PATCH", /^\/api\/bookmarks\/[a-f0-9-]{36}$/],
  ["POST", /^\/api\/bookmarks\/[a-f0-9-]{36}\/snapshot$/],
  ["PUT", /^\/api\/tag-icons$/],
];
export const isExtensionRequest = (request, route) =>
  request.headers.get("origin") === extensionOrigin &&
  allowed.some(
    ([method, path]) => request.method === method && path.test(route),
  );
