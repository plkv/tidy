// Talks to the Tidy extension from the library page. Chrome lets the page
// reach Tidy because Tidy names the library in externally_connectable; the
// extension's id is fixed by the key in its manifest.
import { extensionId } from "../config";

type Runtime = {
  sendMessage: (
    id: string,
    message: unknown,
    callback: (answer: unknown) => void,
  ) => void;
  lastError?: unknown;
};
const runtime = () =>
  (globalThis as unknown as { chrome?: { runtime?: Runtime } }).chrome
    ?.runtime;

function ask(message: unknown): Promise<{ ok?: boolean } | null> {
  return new Promise((resolve) => {
    const chrome = runtime();
    if (!chrome?.sendMessage) return resolve(null);
    try {
      chrome.sendMessage(extensionId, message, (answer) => {
        void chrome.lastError;
        resolve((answer as { ok?: boolean }) ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

// Known before the first click, so a click without Tidy can still open the
// site at once (a tab opened later would be blocked as a popup).
let installed = false;
const look = () =>
  void ask({ type: "ping" }).then((answer) => {
    installed = !!answer?.ok;
  });
look();

// Opens the site with Tidy's panel over it; without Tidy, just the site.
// Returns whether Tidy took it.
export function openInTidy(url: string) {
  if (!installed) {
    window.open(url, "_blank", "noopener,noreferrer");
    // Tidy may have been busy starting when the page loaded.
    look();
    return false;
  }
  void ask({ type: "open", url });
  return true;
}
