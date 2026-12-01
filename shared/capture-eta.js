// When each waiting screenshot is likely to be taken. The worker runs on the
// cron in wrangler.jsonc ("*/15 * * * *") and takes a few jobs per run in
// run_at order; captures stop for the day once the browser allowance is spent
// and wait until shortly after midnight UTC. This replays that schedule.
export const captureSchedule = {
  interval: 15 * 60000,
  jobsPerRun: 4,
  // processOne reserves 45 seconds and starts a capture only while the day
  // has used at most 540 - 45 seconds.
  reserve: 45,
  dailySeconds: 540,
  // Seconds a capture is assumed to cost before the day has measured any.
  assumedSeconds: 30,
  // Days replayed at most; a screenshot further away gets no estimate.
  horizonDays: 7,
};

const day = (time) => new Date(time).toISOString().slice(0, 10);
const typeOrder = { health: 0, capture: 1, tag: 2 };

// jobs: queued and running jobs of every type, as { bookmark_id, type,
// status, run_at }; usage: today's browser seconds and finished captures.
// Returns { [bookmark_id]: time } for queued captures.
export function captureEstimates(
  jobs,
  { now, browserSeconds = 0, captures = 0, jobsPerRun } = {},
  schedule = captureSchedule,
) {
  const perRun = Number(jobsPerRun) || schedule.jobsPerRun;
  const cost = Math.min(
    schedule.reserve,
    Math.max(
      1,
      captures > 0 ? browserSeconds / captures : schedule.assumedSeconds,
    ),
  );
  const queue = jobs
    .filter((job) => job.status === "queued")
    .map((job) => ({ ...job, run_at: Number(job.run_at) || 0 }));
  const estimates = {};
  let used = browserSeconds;
  let today = day(now);
  const end = now + schedule.horizonDays * 86400000;
  // A job that is running now takes a slot of the coming run only if it is
  // still running then; leases are short, so the next run starts empty.
  for (
    let run = Math.ceil((now + 1) / schedule.interval) * schedule.interval;
    run <= end && queue.length;
    run += schedule.interval
  ) {
    if (day(run) !== today) {
      today = day(run);
      used = 0;
    }
    for (let slot = 0; slot < perRun; slot++) {
      const browser = used <= schedule.dailySeconds - schedule.reserve;
      let best = -1;
      for (let i = 0; i < queue.length; i++) {
        const job = queue[i];
        if (job.run_at > run || (job.type === "capture" && !browser)) continue;
        if (
          best < 0 ||
          job.run_at < queue[best].run_at ||
          (job.run_at === queue[best].run_at &&
            (typeOrder[job.type] ?? 3) < (typeOrder[queue[best].type] ?? 3))
        )
          best = i;
      }
      if (best < 0) break;
      const [job] = queue.splice(best, 1);
      if (job.type === "capture") {
        used += cost;
        estimates[job.bookmark_id] = run;
      }
    }
  }
  return estimates;
}
