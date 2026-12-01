import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { api } from "./utils";
import { timing } from "../config";
import { copy } from "../content";
import type { Bookmark } from "../types";

// When each waiting screenshot is expected, read from the worker while any
// capture waits, with the clock difference to the server taken out.
type Estimates = { at: Record<string, number>; skew: number; now: number };
const CaptureEtaContext = createContext<Estimates>({
  at: {},
  skew: 0,
  now: Date.now(),
});

const waitingCapture = (b: Bookmark) =>
  b.jobs.some((job) => job.type === "capture" && job.status === "queued");

export function CaptureEtaProvider({
  bookmarks,
  children,
}: {
  bookmarks: Bookmark[];
  children: ReactNode;
}) {
  const [state, setState] = useState<Estimates>({
    at: {},
    skew: 0,
    now: Date.now(),
  });
  const waiting = bookmarks
    .filter(waitingCapture)
    .map((b) => b.id)
    .join(",");
  useEffect(() => {
    if (!waiting) return;
    let stopped = false;
    const read = () =>
      api<{ now: number; estimates: Record<string, number> }>(
        "/api/capture-queue",
      )
        .then((data) => {
          if (!stopped)
            setState({
              at: data.estimates,
              skew: Date.now() - data.now,
              now: Date.now(),
            });
        })
        .catch(() => {});
    void read();
    const timer = setInterval(read, timing.libraryPoll);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [waiting]);
  // The wording counts down by the minute.
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(
      () => setState((current) => ({ ...current, now: Date.now() })),
      timing.etaTick,
    );
    return () => clearInterval(timer);
  }, [waiting]);
  return (
    <CaptureEtaContext.Provider value={state}>
      {children}
    </CaptureEtaContext.Provider>
  );
}

const dayStart = (time: number) => new Date(time).setHours(0, 0, 0, 0);

// "Screenshot in about 15 min", "Screenshot at 18:45", "Screenshot tomorrow"
// or a date; null when the queue gives no time for this site.
export function useCaptureEta(id: string) {
  const { at, skew, now } = useContext(CaptureEtaContext);
  const server = at[id];
  if (!server) return null;
  const time = server + skew;
  const minutes = Math.ceil((time - now) / 60000);
  if (minutes <= timing.etaSoonMinutes) return copy.screenshotSoon;
  if (minutes < 60)
    return copy.screenshotInMinutes(
      Math.ceil(minutes / timing.etaRoundMinutes) * timing.etaRoundMinutes,
    );
  const days = Math.round((dayStart(time) - dayStart(now)) / 86400000);
  if (days === 0)
    return copy.screenshotAt(
      new Intl.DateTimeFormat("en-GB", {
        hour: "2-digit",
        minute: "2-digit",
      }).format(time),
    );
  if (days === 1) return copy.screenshotTomorrow;
  return copy.screenshotOn(
    new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" }).format(
      time,
    ),
  );
}
