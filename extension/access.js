// Opened by the library's "Open in Tidy" the first time: access to sites is
// asked for here, on a click, as Chrome requires. Once allowed, this tab
// becomes the site and Tidy's panel opens over it.
const site = new URL(location.href).searchParams.get("url") || "";
const status = document.getElementById("status");

document.getElementById("allow").addEventListener("click", async () => {
  const granted = await chrome.permissions
    .request({ origins: ["<all_urls>"] })
    .catch(() => false);
  if (!granted) {
    status.textContent = "Tidy can still open the site. Click Tidy there.";
    status.dataset.tone = "muted";
    status.hidden = false;
    return;
  }
  if (!/^https?:\/\//.test(site)) return window.close();
  chrome.runtime.sendMessage({ type: "open-here" });
  location.replace(site);
});

document.getElementById("cancel").addEventListener("click", () => {
  if (/^https?:\/\//.test(site)) location.replace(site);
  else window.close();
});
