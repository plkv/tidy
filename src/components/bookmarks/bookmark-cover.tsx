import {
  previewImagePath,
  previewLimits,
} from "../../../shared/preview-path.js";
import { createContext, useContext, useState, useEffect, useRef } from "react";
import { copy } from "../../content";
import type { Bookmark } from "../../types";
import { cn } from "../../lib/utils";
import { useCaptureEta } from "../../lib/capture-eta";
import { Icon } from "../ui/icon";
import { hasProblem, problemKind } from "../../../shared/problems.js";

// A cover with no picture yet shows a viewfinder (Lucide scan-line, ISC);
// its line scans while a picture is on its way and rests when there is none.
// It is drawn inline because CSS cannot move a part of a sprite symbol.
function Viewfinder({ scanning }: { scanning: boolean }) {
  return (
    <svg
      className="icon icon-large viewfinder"
      viewBox="0 0 24 24"
      data-scanning={scanning || undefined}
      aria-hidden="true"
      focusable="false"
    >
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <path className="viewfinder-line" d="M7 12h10" />
    </svg>
  );
}

// Where a cover's pictures come from: the library's own addresses, or the
// public ones of a shared selection, which shows no notes for the owner.
export const CoverSource = createContext({
  screenshot: (file: string) => `/screenshots/${file}`,
  preview: (path: string) => path,
  notes: true,
});

export function Cover({
  bookmark,
  large = false,
}: {
  bookmark: Bookmark;
  large?: boolean;
}) {
  const [loadedScreenshot, setLoadedScreenshot] = useState<string | null>(null);
  const [failed, setFailed] = useState<string[]>([]);
  const [loadedPreview, setLoadedPreview] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [screenshotAttempt, setScreenshotAttempt] = useState(0);
  const [visible, setVisible] = useState(false);
  const frame = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const observer = new IntersectionObserver(([entry]) =>
      setVisible(entry.isIntersecting),
    );
    if (frame.current) observer.observe(frame.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    setAttempt(0);
    setScreenshotAttempt(0);
    setFailed([]);
  }, [bookmark.id, bookmark.og_image_url, bookmark.screenshot]);
  const eta = useCaptureEta(bookmark.id);
  const source = useContext(CoverSource);
  const capturing = bookmark.jobs?.some(
    (job) => job.type === "capture" && job.status === "running",
  );
  // A capture in the queue is not a failure: the cover says it is waiting.
  const waiting = bookmark.jobs?.some(
    (job) => job.type === "capture" && job.status === "queued",
  );
  const screenshot = bookmark.screenshot
    ? `${source.screenshot(bookmark.screenshot)}?retry=${screenshotAttempt}`
    : null;
  const screenshotAvailable = !!screenshot && !failed.includes(screenshot);
  useEffect(() => {
    if (
      !visible ||
      !screenshot ||
      !failed.includes(screenshot) ||
      screenshotAttempt >= previewLimits.maxRetries
    )
      return;
    const timer = setTimeout(
      () => setScreenshotAttempt((value) => value + 1),
      previewLimits.retryDelay,
    );
    return () => clearTimeout(timer);
  }, [visible, screenshot, failed, screenshotAttempt]);
  const ready = screenshotAvailable && loadedScreenshot === screenshot;
  const path = previewImagePath(bookmark, { discover: !screenshotAvailable });
  const proxy = path ? `${source.preview(path)}&retry=${attempt}` : null;
  const og = proxy && failed.includes(proxy) ? bookmark.og_image_url : proxy;
  const ogAvailable = !!og && !failed.includes(og);
  useEffect(() => {
    if (
      !visible ||
      ready ||
      (og && loadedPreview === og) ||
      !proxy ||
      !failed.includes(proxy) ||
      attempt >= previewLimits.maxRetries
    )
      return;
    const timer = setTimeout(() => {
      setAttempt((value) => value + 1);
    }, previewLimits.retryDelay);
    return () => clearTimeout(timer);
  }, [visible, ready, og, loadedPreview, proxy, failed, attempt]);
  const markFailed = (source: string) =>
    setFailed((old) => (old.includes(source) ? old : [...old, source]));
  // A picture whose server never answers would spin for ever: after a while
  // it counts as failed, along with the same picture fetched directly, and
  // is not asked for again.
  const pending = !ready && ogAvailable && loadedPreview !== og ? og : null;
  useEffect(() => {
    if (!visible || !pending) return;
    const timer = setTimeout(() => {
      setFailed((old) => [
        ...new Set([...old, pending, bookmark.og_image_url ?? pending]),
      ]);
      setAttempt(previewLimits.maxRetries);
    }, previewLimits.loadTimeout);
    return () => clearTimeout(timer);
  }, [visible, pending, bookmark.og_image_url]);
  const problem = hasProblem(bookmark) ? problemKind(bookmark) : null;
  const problemLabel = problem
    ? copy.problemKinds[problem as keyof typeof copy.problemKinds]
    : null;
  const ogShown = !ready && !!og && loadedPreview === og;
  return (
    <div ref={frame} className={cn("cover-media", large && "cover-large")}>
      {!ready && !(og && loadedPreview === og) && (
        <div
          className={cn(
            "cover-placeholder",
            !ogAvailable && bookmark.capture_error && "cover-error",
          )}
        >
          {/* A picture that exists and is on its way spins; a screenshot
              still to be taken scans; a site with no picture rests. */}
          {!capturing && (ogAvailable || screenshotAvailable) ? (
            <Icon name="spinner" size="large" className="cover-spinner" />
          ) : (
            <Viewfinder scanning={!!(capturing || waiting)} />
          )}
          <span>
            {capturing
              ? copy.processing
              : ogAvailable || screenshotAvailable
                ? copy.loading
                : waiting
                  ? (eta ?? copy.waiting)
                  : (problemLabel ?? copy.previewUnavailable)}
          </span>
          {capturing && (
            <span className="progress-track">
              <span />
            </span>
          )}
        </div>
      )}
      {!ready && ogAvailable && (
        <img
          className={cn(
            "cover-image",
            "cover-og",
            loadedPreview !== og && "cover-image-pending",
          )}
          data-preview-source="og"
          src={og}
          alt={copy.previewAlt(bookmark.title)}
          loading={large ? "eager" : "lazy"}
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoadedPreview(og)}
          onError={() => markFailed(og)}
        />
      )}
      {screenshotAvailable && (
        <img
          className={cn(
            "cover-image",
            "cover-screenshot",
            !ready && "cover-image-pending",
          )}
          data-preview-source="screenshot"
          src={screenshot!}
          alt={copy.homepageAlt(bookmark.title)}
          loading={large ? "eager" : "lazy"}
          decoding="async"
          onLoad={() => setLoadedScreenshot(screenshot)}
          onError={() => markFailed(screenshot!)}
        />
      )}
      {/* Over a shown picture: "No screenshot" when it is the site's share
          picture, then what stands in the way. */}
      {source.notes && (ready || ogShown) && (ogShown || problemLabel) && (
        <span className="cover-badges">
          {ogShown && <span className="cover-badge">{copy.noScreenshot}</span>}
          {problemLabel && (
            <span className="cover-badge">{problemLabel}</span>
          )}
        </span>
      )}
    </div>
  );
}
