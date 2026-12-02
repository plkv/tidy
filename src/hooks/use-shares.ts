import { useCallback, useState } from "react";
import { copy } from "../content";
import { shareCard } from "../config";
import type { Bookmark, Notice } from "../types";
import { api } from "../lib/utils";
import { describeView } from "../lib/view-title";
import { drawShareCard } from "../lib/share-card";
import { libraryView } from "../../shared/library-view.js";
import { hasProblem } from "../../shared/problems.js";

export type ShareView = {
  siteType?: string;
  pageType?: string;
  tag?: string;
  font?: string;
  color?: string;
  query?: string;
  sort?: string;
};
export type Share = {
  token: string;
  view: ShareView;
  title: string;
  createdAt: number;
};

export const shareUrl = (token: string) => `${location.origin}/s/${token}`;

// What a visitor of a link sees: the view's sites, without those that are down.
export const sharedSites = (bookmarks: Bookmark[], view: ShareView) =>
  libraryView(
    bookmarks.filter((b) => !b.archived_at && !hasProblem(b)),
    view,
  );

// The owner's public links: made from the current view (an equal view keeps
// its link), listed in settings, removed with undo. Each link gets its preview
// picture drawn here and saved beside it.
export function useShares({
  bookmarks,
  notify,
}: {
  bookmarks: Bookmark[];
  notify: (notice: Notice) => void;
}) {
  const [shares, setShares] = useState<Share[] | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try {
      setShares((await api<{ shares: Share[] }>("/api/shares")).shares);
    } catch (e) {
      setError((e as Error).message);
    }
  }, []);
  // The preview picture is a nicety: a link works without it.
  async function drawCard(share: Share, view: ShareView, title: string) {
    try {
      const sites = sharedSites(bookmarks, view);
      const card = await drawShareCard({
        title: share.title || title,
        count: copy.siteCount(sites.length),
        pictures: sites
          .filter((b) => b.screenshot)
          .slice(0, shareCard.columns * 3)
          .map((b) => `/screenshots/${b.screenshot}`),
      });
      await fetch(`/api/shares/${share.token}/card`, {
        method: "PUT",
        headers: { "content-type": "image/jpeg" },
        body: card,
      });
    } catch {}
  }
  async function save(view: ShareView, token?: string) {
    const title = describeView(view);
    const { share } = await api<{ share: Share }>("/api/shares", {
      method: "POST",
      body: JSON.stringify({ view, title, token }),
    });
    setShares((current) => [
      share,
      ...(current ?? []).filter((s) => s.token !== share.token),
    ]);
    // The link is ready now; its preview picture follows in the background.
    void drawCard(share, view, title);
    return share;
  }
  // Makes or finds the link of a view and puts it on the clipboard.
  async function share(view: ShareView) {
    try {
      const url = shareUrl((await save(view)).token);
      try {
        await navigator.clipboard.writeText(url);
        notify({ text: copy.linkCopied });
      } catch {
        notify({ text: url });
      }
    } catch (e) {
      notify({ text: (e as Error).message });
    }
  }
  async function copyLink(share: Share) {
    try {
      await navigator.clipboard.writeText(shareUrl(share.token));
      notify({ text: copy.linkCopied });
    } catch {
      notify({ text: shareUrl(share.token) });
    }
  }
  async function remove(share: Share) {
    try {
      await api(`/api/shares/${share.token}`, { method: "DELETE" });
      setShares((current) =>
        (current ?? []).filter((s) => s.token !== share.token),
      );
      notify({
        text: copy.linkRemoved,
        undo: () => {
          notify(null);
          void save(share.view, share.token).catch((e) =>
            notify({ text: (e as Error).message }),
          );
        },
      });
    } catch (e) {
      notify({ text: (e as Error).message });
    }
  }
  return { shares, error, load, share, copyLink, remove };
}
