import { library } from "./config.js";
// A copy of shared/pixel-accents.js (tests/pixel-accents.test.js keeps them equal).
import { pixelAccents, pixelAccentSettings, mergeAccents } from "./pixel-accents.js";

const timeout = 15000;
const windowSize = { width: 420, height: 820 };

// A click on the toolbar button (or the shortcut) puts the panel over the page,
// or takes it down if it is already there. Pages that do not let extensions in
// (the Chrome Web Store, the PDF viewer, chrome:// pages) get the same panel in
// a small window instead.
chrome.action.onClicked.addListener((tab) => openPanel(tab));
// Reachable from the DevTools console of the service worker, and from checks.
self.openPanel = openPanel;

// The toolbar icon follows the browser's colour scheme: dark ink on a light
// toolbar, light ink on a dark one. A service worker cannot read the scheme,
// so a small offscreen page (theme.html) watches it and reports each change.
const toolbarIcon = (dark) =>
  Object.fromEntries(
    [16, 32].map((size) => [size, `icons/${dark ? "dark/" : ""}${size}.png`]),
  );
async function watchColorScheme() {
  if (!chrome.offscreen || (await chrome.offscreen.hasDocument())) return;
  await chrome.offscreen
    .createDocument({
      url: "theme.html",
      reasons: ["MATCH_MEDIA"],
      justification: "Match the toolbar icon to the colour scheme.",
    })
    .catch(() => {});
}
watchColorScheme();

// The library asks Tidy to open a saved site the cloud cannot picture (bot
// protection, a slow page): the site opens in a new tab and, once loaded, the
// panel opens over it, ready for Update. Only the library's own address may
// ask. Opening the panel on a tab the owner did not click needs access to
// sites, asked for once on a page of Tidy's own.
const siteAccess = { origins: ["<all_urls>"] };
chrome.runtime.onMessageExternal.addListener((message, sender, reply) => {
  const from = sender.origin || (sender.url && new URL(sender.url).origin);
  if (from !== new URL(library).origin) return;
  if (message?.type === "ping") {
    reply({ ok: true });
    return;
  }
  if (message?.type !== "open" || !/^https?:\/\//.test(message.url ?? ""))
    return;
  openFromLibrary(message.url).then(reply, () => reply({ ok: false }));
  return true;
});

async function openFromLibrary(url) {
  if (!(await chrome.permissions.contains(siteAccess))) {
    await chrome.tabs.create({
      url: chrome.runtime.getURL(`access.html?url=${encodeURIComponent(url)}`),
    });
    return { ok: true, asked: true };
  }
  const tab = await chrome.tabs.create({ url, active: true });
  // The library hears back at once; the panel follows when the page is ready.
  void openWhenLoaded(tab.id);
  return { ok: true };
}

// A heavy page may never finish loading; the panel opens after a while anyway.
const loadWait = 20000;
const settleWait = 1500;
async function openWhenLoaded(tabId) {
  await new Promise(async (resolve) => {
    const done = () => {
      clearTimeout(timer);
      chrome.tabs.onUpdated.removeListener(listen);
      resolve();
    };
    const listen = (id, info) => {
      if (id === tabId && info.status === "complete") done();
    };
    const timer = setTimeout(done, loadWait);
    chrome.tabs.onUpdated.addListener(listen);
    // A light page may have finished before anyone listened.
    const now = await chrome.tabs.get(tabId).catch(() => null);
    if (!now || (now.status === "complete" && now.url !== "about:blank")) done();
  });
  // Fonts and the first images settle before the picture is taken.
  await new Promise((resolve) => setTimeout(resolve, settleWait));
  const tab = await chrome.tabs.get(tabId).catch(() => null);
  if (tab) await openPanel(tab);
}

// Chrome waits for a page to finish loading before it runs an extension's
// script, and a heavy page may never finish: every step here runs at once and
// gives up after a few seconds, so a click always ends in a panel.
const stepTime = 3000;
function within(promise, ms = stepTime) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("The page did not answer.")), ms),
    ),
  ]);
}
async function run(tabId, func, args = []) {
  const [{ result }] = await within(
    chrome.scripting.executeScript({
      target: { tabId },
      func,
      args,
      injectImmediately: true,
    }),
  );
  return result;
}

async function openPanel(tab) {
  if (!tab?.id) return;
  let page = { url: tab.url || "", title: tab.title || "", description: "" };
  try {
    // A panel left on the page by an earlier copy of the extension (after an
    // update or a reload) is dead: it is replaced, not toggled.
    const present = await run(tab.id, () =>
      Boolean(document.getElementById("tidy-panel-host")),
    );
    if (present && (await panelAlive(tab.id))) {
      await run(tab.id, closePanel);
      return;
    }
    // The picture is taken before the panel covers the page.
    const shot = await capture(tab.windowId);
    page = { ...page, ...(await run(tab.id, readPage)) };
    prefetch(page);
    await remember(tab.id, { page, shot });
    await run(tab.id, showPanel, [
      chrome.runtime.getURL(`panel.html?tab=${tab.id}`),
    ]);
  } catch {
    prefetch(page);
    await remember(tab.id, { page, shot: await capture(tab.windowId) });
    await openWindow(tab);
  }
}

async function panelAlive(tabId) {
  try {
    const contexts = await within(
      chrome.runtime.getContexts({ contextTypes: ["TAB"] }),
    );
    return contexts.some(
      (c) => c.tabId === tabId && c.documentUrl?.includes("/panel.html"),
    );
  } catch {
    return false;
  }
}

async function openWindow(tab) {
  const url = `panel.html?tab=${tab.id}&window=1`;
  const parent = await chrome.windows.get(tab.windowId).catch(() => null);
  const place = parent
    ? {
        left: Math.round(parent.left + parent.width - windowSize.width - 16),
        top: Math.round(parent.top + 80),
      }
    : {};
  // Chrome refuses a position mostly off screen; then it picks one itself.
  try {
    await chrome.windows.create({
      url,
      type: "popup",
      ...windowSize,
      ...place,
    });
  } catch {
    await chrome.windows.create({ url, type: "popup", ...windowSize });
  }
}

const remember = (tabId, value) =>
  chrome.storage.session.set({ [`page:${tabId}`]: value });

chrome.tabs.onRemoved.addListener((tabId) => {
  chrome.storage.session.remove(`page:${tabId}`);
});

async function capture(windowId) {
  try {
    return await within(
      chrome.tabs.captureVisibleTab(windowId, { format: "jpeg", quality: 70 }),
    );
  } catch {
    return null;
  }
}

// Runs in the page. Besides the title it reads what the cloud capture would:
// the page text, its fonts and colours, and whether the page marks itself as
// an article.
function readPage() {
  const meta = (selector) =>
    document.querySelector(selector)?.getAttribute("content")?.trim() || "";
  const article =
    /^article$/i.test(meta('meta[property="og:type"]')) ||
    [...document.querySelectorAll('script[type="application/ld+json"]')].some(
      (script) =>
        /"@type"\s*:\s*"(?:Article|BlogPosting|NewsArticle|Report)"/.test(
          script.textContent || "",
        ),
    );
  // The same reading as visualMetadataScript in shared/capture-page.js.
  const generic = new Set(["serif", "sans-serif", "monospace", "system-ui", "ui-sans-serif", "ui-serif", "inherit", "initial", "-apple-system", "blinkmacsystemfont"]);
  const faces = [...document.fonts]
    .filter((face) => face.status === "loaded")
    .map((face) => face.family.replaceAll('"', "").replaceAll("'", ""));
  const fonts = new Map();
  const colors = new Map();
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  const hex = (value) => {
    if (!value || value === "transparent" || value === "rgba(0, 0, 0, 0)") return null;
    context.clearRect(0, 0, 1, 1);
    context.fillStyle = value;
    context.fillRect(0, 0, 1, 1);
    const p = context.getImageData(0, 0, 1, 1).data;
    if (p[3] < 220) return null;
    return "#" + [...p.slice(0, 3)].map((v) => v.toString(16).padStart(2, "0")).join("");
  };
  const visible = (el) => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return r.bottom > 0 && r.top < innerHeight && r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
  };
  // The panel itself is not part of the page.
  const ours = (el) => !!el.closest("#tidy-panel-host");
  const elements = [...document.querySelectorAll("body,main,header,section,h1,h2,p,a,button")]
    .filter(visible)
    .slice(0, 300);
  for (const element of elements) {
    if (ours(element) || !element.textContent?.trim()) continue;
    const style = getComputedStyle(element);
    const families = style.fontFamily.split(",").map((f) => f.trim().replaceAll('"', "").replaceAll("'", ""));
    const family = families.find((f) => faces.includes(f)) ?? families.find((f) => !generic.has(f.toLowerCase()));
    if (family) fonts.set(family, (fonts.get(family) ?? 0) + Math.min(element.textContent.length, 300));
  }
  // Colours: backgrounds and accents (buttons, links, headings and gradients
  // in a colour of their own); an accent outranks a background, which outranks
  // text, whichever was seen first.
  const rank = { text: 0, background: 1, accent: 2 };
  const chroma = (key) => {
    const v = [1, 3, 5].map((i) => parseInt(key.slice(i, i + 2), 16) / 255);
    return Math.max(...v) - Math.min(...v);
  };
  const paint = (value, role, weight, accentChroma) => {
    const key = hex(value);
    if (!key) return;
    if (accentChroma !== undefined && chroma(key) >= accentChroma) role = "accent";
    const previous = colors.get(key);
    colors.set(key, {
      hex: key,
      role: previous && rank[previous.role] > rank[role] ? previous.role : role,
      weight: (previous?.weight ?? 0) + weight,
    });
  };
  const controls = "a,button,[role=button],input[type=submit],input[type=button]";
  const ownText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
  const painted = [...document.querySelectorAll("body,main,header,nav,section,footer,article,aside,div,h1,h2,h3,p,li,span,strong,em," + controls)]
    .filter((el) => !ours(el) && visible(el))
    .slice(0, 1500);
  for (const element of painted) {
    const style = getComputedStyle(element);
    const r = element.getBoundingClientRect();
    const area = Math.min(r.width, innerWidth) * Math.min(r.height, innerHeight);
    const control = element.matches(controls);
    paint(style.backgroundColor, "background", control ? Math.max(area, 1000) : area, control ? 0.2 : undefined);
    const stops = style.backgroundImage.match(/rgba?\([^)]*\)/g) ?? [];
    for (const stop of stops) paint(stop, "background", area / stops.length, 0.2);
    if (control && parseFloat(style.borderTopWidth) >= 1) paint(style.borderTopColor, "text", 1000, 0.2);
    if (ownText(element)) paint(style.color, "text", Math.min(area, 5000), 0.3);
  }
  const ranked = [...colors.values()].sort((a, b) => b.weight - a.weight);
  const close = (a, b) =>
    [1, 3, 5].every((i) => Math.abs(parseInt(a.hex.slice(i, i + 2), 16) - parseInt(b.hex.slice(i, i + 2), 16)) <= 24);
  const picked = [];
  const take = (role, limit) => {
    for (const c of ranked)
      if (c.role === role && picked.filter((p) => p.role === role).length < limit && !picked.some((p) => close(p, c)))
        picked.push(c);
  };
  take("background", 2);
  take("accent", 3);
  for (const c of ranked) if (picked.length < 5 && !picked.includes(c)) picked.push(c);
  return {
    url: location.href,
    title:
      meta('meta[property="og:title"]') ||
      document.title.trim() ||
      location.host,
    description: (
      meta('meta[name="description"]') ||
      meta('meta[property="og:description"]')
    ).slice(0, 300),
    article,
    ogImage: meta('meta[property="og:image"]') || null,
    content: (document.querySelector("main")?.innerText || document.body?.innerText || "")
      .replace(/\s+/g, " ")
      .slice(0, 10000),
    fonts: [...fonts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([family]) => family),
    colors: picked.sort((a, b) => b.weight - a.weight).map(({ hex, role }) => ({ hex, role })),
  };
}

// Runs in the page.
function closePanel() {
  document
    .getElementById("tidy-panel-host")
    ?.dispatchEvent(new Event("tidy-close"));
}

// Runs in the page. The panel is the extension's own page in a frame, so the
// site's CSS never reaches it, and it stays until it is closed on purpose.
function showPanel(src) {
  const id = "tidy-panel-host";
  document.getElementById(id)?.remove();
  const host = document.createElement("div");
  host.id = id;
  // Every property is declared so a site's own rules cannot hide or move it.
  const styles = {
    display: "block",
    visibility: "visible",
    // Hidden until the panel has drawn itself at its real height.
    opacity: "0",
    position: "fixed",
    top: "16px",
    right: "16px",
    bottom: "auto",
    left: "auto",
    margin: "0",
    padding: "0",
    width: "400px",
    height: "200px",
    "max-width": "calc(100vw - 32px)",
    "max-height": "calc(100vh - 32px)",
    "min-width": "0",
    "min-height": "0",
    transform: "none",
    filter: "none",
    "clip-path": "none",
    "pointer-events": "auto",
    "z-index": "2147483647",
    "border-radius": "20px",
    border: "0",
    overflow: "hidden",
    background: "transparent",
    "color-scheme": "normal",
  };
  for (const [name, value] of Object.entries(styles))
    host.style.setProperty(name, value, "important");
  const root = host.attachShadow({ mode: "closed" });
  const frame = document.createElement("iframe");
  frame.src = src;
  frame.title = "Tidy";
  frame.style.cssText =
    "position:absolute;inset:0;width:100%;height:100%;border:0;display:block;background:transparent;color-scheme:normal";
  root.append(frame);

  // A page that refuses the frame gets the panel in a window instead.
  const fallback = setTimeout(() => {
    close();
    chrome.runtime.sendMessage({ type: "fallback" }).catch(() => {});
  }, 5000);
  const close = () => {
    clearTimeout(fallback);
    window.removeEventListener("message", onMessage);
    window.removeEventListener("keydown", onKey, true);
    host.remove();
  };
  // Only the panel's own frame may resize or close it.
  const onMessage = (event) => {
    if (event.source !== frame.contentWindow) return;
    const { type, height } = event.data || {};
    if (type === "tidy-ready") clearTimeout(fallback);
    if (type === "tidy-size") {
      host.style.setProperty("height", `${Math.ceil(height)}px`, "important");
      host.style.setProperty("opacity", "1", "important");
    }
    if (type === "tidy-close") close();
  };
  const onKey = (event) => {
    if (event.key === "Escape") close();
  };
  window.addEventListener("message", onMessage);
  window.addEventListener("keydown", onKey, true);
  host.addEventListener("tidy-close", close);
  frame.addEventListener("load", () => frame.focus());
  document.documentElement.append(host);
}

// The panel asks; the network calls run here, where the extension's own origin
// and the owner's library session apply.
chrome.runtime.onMessage.addListener((message, sender, reply) => {
  if (message?.type === "color-scheme") {
    chrome.action.setIcon({ path: toolbarIcon(message.dark) }).catch(() => {});
    return false;
  }
  // The access page, once allowed, has become the site's tab.
  if (message?.type === "open-here" && sender.tab?.id) {
    openWhenLoaded(sender.tab.id).then(() => reply({ ok: true }));
    return true;
  }
  handle(message, sender).then(reply, (error) =>
    reply({ status: 0, data: { error: error.message } }),
  );
  return true;
});

async function api(path, options = {}) {
  let response;
  try {
    response = await fetch(new URL(path, library), {
      credentials: "include",
      signal: AbortSignal.timeout(timeout),
      ...options,
      headers: { "content-type": "application/json", ...options.headers },
    });
  } catch {
    return { status: 0, data: {} };
  }
  const data = await response.json().catch(() => ({}));
  return { status: response.status, data };
}

// The library is asked about the page the moment the button is clicked, while
// the panel is still being put up; the panel then picks up that answer.
const early = new Map();
function prefetch(page) {
  if (!/^https?:\/\//.test(page.url)) return;
  early.set(page.url, { at: Date.now(), answer: ask(page.url, page.article) });
}
const ask = (url, article) =>
  api(
    `/api/extension/lookup?url=${encodeURIComponent(url)}${article ? "&article=1" : ""}`,
  );
async function lookup(url, article) {
  const waiting = early.get(url);
  early.delete(url);
  const result =
    waiting && Date.now() - waiting.at < 10000
      ? await waiting.answer
      : await ask(url, article);
  // The lists are kept so the next panel draws its fields at once.
  if (result.status === 200)
    chrome.storage.local.set({
      options: {
        categories: result.data.categories,
        pages: result.data.pages,
        industries: result.data.industries,
        labels: result.data.labels,
        icons: result.data.icons,
        counts: result.data.counts,
      },
    });
  return result;
}

const patch = (id, fields) =>
  api(`/api/bookmarks/${id}`, {
    method: "PATCH",
    body: JSON.stringify(fields),
  });

// Adds the site, applies the chosen fields, and gives it the picture taken
// when the button was clicked.
async function saveSite(message) {
  const added = await api("/api/bookmarks", {
    method: "POST",
    body: JSON.stringify({ url: message.url }),
  });
  if (!added.data.bookmark) return added;
  let result = added;
  if (Object.keys(message.fields).length) {
    const edited = await patch(added.data.bookmark.id, message.fields);
    if (edited.status !== 200) return edited;
    result = { status: added.status, data: { ...added.data, ...edited.data } };
  }
  // A site that was already saved keeps its picture; a new one gets it.
  await sendSnapshot(message.tab, result.data.bookmark, message.url, {
    picture: !result.data.bookmark.screenshot,
  });
  return result;
}

// What was read from the page goes to the site. With a picture (a new site,
// or "Add screenshot" ticked) it becomes the site's screenshot along with the
// page's text, fonts and colours; without one it only fills what the site
// lacks. Nothing is sent when the address was changed in the panel. A failure
// here does not fail the save: the cloud takes the picture instead.
async function sendSnapshot(tabId, bookmark, url, { picture = true } = {}) {
  if (!tabId || !bookmark) return;
  const key = `page:${tabId}`;
  const { page, shot } = (await chrome.storage.session.get(key))[key] || {};
  if (!page || url !== page.url) return;
  try {
    const image = picture && shot ? await fitPicture(shot) : undefined;
    if (picture && !image) return;
    // Colours shown in pictures and video, read from the tab's picture.
    const colors = shot
      ? mergeAccents(page.colors ?? [], await shotAccents(shot).catch(() => []))
      : page.colors;
    return await api(`/api/bookmarks/${bookmark.id}/snapshot`, {
      method: "POST",
      body: JSON.stringify({
        pageUrl: page.url,
        ...(image ? { image } : {}),
        title: page.title,
        description: page.description,
        content: page.content,
        ogImage: page.ogImage,
        fonts: page.fonts,
        colors,
      }),
    });
  } catch {}
}

async function shotAccents(dataUrl) {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const { width, height } = pixelAccentSettings;
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext("2d");
  context.drawImage(bitmap, 0, 0, width, height);
  return pixelAccents(context.getImageData(0, 0, width, height).data, 4);
}

// The library keeps pictures 1440 px wide, like its own screenshots, and
// under 700 KB.
async function fitPicture(dataUrl) {
  const bitmap = await createImageBitmap(await (await fetch(dataUrl)).blob());
  const width = Math.min(1440, bitmap.width);
  const height = Math.round((bitmap.height * width) / bitmap.width);
  const canvas = new OffscreenCanvas(width, height);
  canvas.getContext("2d").drawImage(bitmap, 0, 0, width, height);
  for (const quality of [0.82, 0.7, 0.55]) {
    const blob = await canvas.convertToBlob({ type: "image/jpeg", quality });
    if (blob.size <= 690000) {
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (let i = 0; i < bytes.length; i += 32768)
        binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
      return `data:image/jpeg;base64,${btoa(binary)}`;
    }
  }
  return null;
}

// A check mark on the toolbar button confirms a save after the panel closes.
async function confirmSaved(tabId) {
  if (!tabId) return;
  const tab = { tabId };
  await chrome.action
    .setBadgeBackgroundColor({ color: "#267447", ...tab })
    .catch(() => {});
  await chrome.action.setBadgeText({ text: "✓", ...tab }).catch(() => {});
  setTimeout(
    () => chrome.action.setBadgeText({ text: "", ...tab }).catch(() => {}),
    2500,
  );
}

async function handle(message, sender) {
  if (message.type === "page") {
    const key = `page:${message.tab}`;
    const stored = (await chrome.storage.session.get(key))[key];
    return stored ? { status: 200, ...stored } : { status: 410 };
  }
  if (message.type === "lookup") return lookup(message.url, message.article);
  if (message.type === "save") {
    const saved = await saveSite(message);
    if (saved.data?.bookmark) await confirmSaved(message.tab);
    return saved;
  }
  // Update saves the panel's changes and takes from the page what the site
  // lacks; with "Add screenshot" ticked the visible tab becomes its picture.
  if (message.type === "update") {
    const updated = await patch(message.id, message.fields);
    if (!updated.data?.bookmark) return updated;
    const sent = await sendSnapshot(message.tab, updated.data.bookmark, message.url, {
      picture: !!message.screenshot,
    });
    if (message.screenshot && !sent?.data?.saved)
      return {
        status: sent?.status ?? 409,
        data: {
          error:
            sent?.data?.reason ||
            sent?.data?.error ||
            "Reload the page and click Tidy again to take a picture.",
        },
      };
    await confirmSaved(message.tab);
    return updated;
  }
  // A tag's icon, chosen in the panel's Browse list; null for the base icon.
  if (message.type === "icon") {
    const result = await api("/api/tag-icons", {
      method: "PUT",
      body: JSON.stringify({ tag: message.tag, icon: message.icon }),
    });
    if (result.status === 200) {
      const { options } = await chrome.storage.local.get("options");
      if (options)
        chrome.storage.local.set({
          options: { ...options, icons: result.data.icons },
        });
    }
    return result;
  }
  if (message.type === "open") {
    await chrome.tabs.create({ url: new URL(message.path, library).href });
    return { status: 200, data: {} };
  }
  if (message.type === "fallback" && sender.tab) {
    await openWindow(sender.tab);
    return { status: 200, data: {} };
  }
  return { status: 400, data: {} };
}
