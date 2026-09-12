import { useCallback, useEffect, useMemo, useState } from "react";

/**
 * Client-side study timer.
 *
 * Source of truth is a small timestamp record in localStorage, so elapsed time
 * is recomputed from the clock: it survives re-renders, tab switches and even a
 * page refresh, and needs no server process. The 1 s tick only forces a render.
 */

type TimerRecord = {
  /** When the current running stretch started (ms). null while paused / not started. */
  runningSince: number | null;
  /** Milliseconds accumulated from previous running stretches. */
  accumulatedMs: number;
  /** First start (ms). */
  startedAt: number | null;
};

const EMPTY: TimerRecord = { runningSince: null, accumulatedMs: 0, startedAt: null };

function storageKey(taskId: string) {
  return `studentos:study-timer:${taskId}`;
}

function read(taskId: string): TimerRecord {
  if (typeof window === "undefined") return EMPTY;
  try {
    const raw = window.localStorage.getItem(storageKey(taskId));
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<TimerRecord>;
    return {
      runningSince: typeof parsed.runningSince === "number" ? parsed.runningSince : null,
      accumulatedMs: typeof parsed.accumulatedMs === "number" ? parsed.accumulatedMs : 0,
      startedAt: typeof parsed.startedAt === "number" ? parsed.startedAt : null,
    };
  } catch {
    return EMPTY;
  }
}

function write(taskId: string, record: TimerRecord) {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey(taskId), JSON.stringify(record));
  } catch {
    /* storage full / disabled — timer still works for this render tree */
  }
}

export function clearStudyTimer(taskId: string) {
  if (typeof window === "undefined") return;
  window.localStorage.removeItem(storageKey(taskId));
}

function elapsedOf(record: TimerRecord, now: number) {
  return record.accumulatedMs + (record.runningSince ? now - record.runningSince : 0);
}

export function useStudyTimer(taskId: string, plannedMinutes: number) {
  // Hydration-safe: start empty, then load the persisted record on the client.
  const [record, setRecord] = useState<TimerRecord>(EMPTY);
  const [hydrated, setHydrated] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    setRecord(read(taskId));
    setHydrated(true);
  }, [taskId]);

  const running = record.runningSince !== null;

  useEffect(() => {
    if (!running) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [running]);

  const update = useCallback(
    (fn: (prev: TimerRecord) => TimerRecord) => {
      setRecord((prev) => {
        const next = fn(prev);
        write(taskId, next);
        return next;
      });
      setNow(Date.now());
    },
    [taskId],
  );

  const start = useCallback(() => {
    update((prev) => {
      if (prev.runningSince) return prev;
      const t = Date.now();
      return { runningSince: t, accumulatedMs: prev.accumulatedMs, startedAt: prev.startedAt ?? t };
    });
  }, [update]);

  const pause = useCallback(() => {
    update((prev) => {
      if (!prev.runningSince) return prev;
      const t = Date.now();
      return {
        runningSince: null,
        accumulatedMs: prev.accumulatedMs + (t - prev.runningSince),
        startedAt: prev.startedAt,
      };
    });
  }, [update]);

  const reset = useCallback(() => {
    clearStudyTimer(taskId);
    setRecord(EMPTY);
  }, [taskId]);

  const elapsedMs = elapsedOf(record, now);
  const plannedMs = plannedMinutes * 60_000;

  return useMemo(
    () => ({
      hydrated,
      started: record.startedAt !== null,
      running,
      paused: record.startedAt !== null && !running,
      elapsedSeconds: Math.floor(elapsedMs / 1000),
      remainingSeconds: Math.max(0, Math.ceil((plannedMs - elapsedMs) / 1000)),
      overtime: elapsedMs >= plannedMs,
      progress: plannedMs > 0 ? Math.min(1, elapsedMs / plannedMs) : 0,
      start,
      pause,
      resume: start,
      reset,
    }),
    [hydrated, record.startedAt, running, elapsedMs, plannedMs, start, pause, reset],
  );
}

export function formatClock(totalSeconds: number) {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const mm = String(m).padStart(2, "0");
  const ss = String(sec).padStart(2, "0");
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}
