// Offscreen page: tells the service worker which colour scheme the browser
// uses, now and after every change, so the toolbar icon can follow it.
// A page that is never drawn does not always get the change event, so the
// scheme is also read every few seconds; only a change is reported.
const dark = matchMedia("(prefers-color-scheme: dark)");
let reported;
const report = () => {
  if (dark.matches === reported) return;
  reported = dark.matches;
  chrome.runtime
    .sendMessage({ type: "color-scheme", dark: reported })
    .catch(() => (reported = undefined));
};
report();
dark.addEventListener("change", report);
setInterval(report, 3000);
