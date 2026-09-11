/**
 * Deterministic study planner.
 *
 * This module is PURE TypeScript: no AI, no network, no Supabase.
 * Gemini never decides task ordering — it only writes human-readable copy.
 *
 * Priority formula:
 *   0.35 * deadlinePressure
 * + 0.25 * subjectWeight
 * + 0.25 * (1 - mastery)
 * + 0.10 * difficulty
 * + 0.15 * backlogAge
 */

export type PlannerTopic = {
  id: string;
  title: string;
  unit: string | null;
  difficulty: number; // 1..3
  mastery: number; // 0..1
  subjectId: string;
  subjectName: string;
  subjectWeight: number; // relative, normalised internally
  subjectColor: string | null;
  /** How many days this topic has been sitting missed/overdue. 0 for fresh plans. */
  backlogDays?: number;
  /** Already completed in a previous plan version — deprioritised, revision only. */
  completed?: boolean;
};

export type PlannerInput = {
  topics: PlannerTopic[];
  startDate: string; // yyyy-mm-dd
  targetDate: string; // yyyy-mm-dd
  dailyMinutes: number;
};

export type ScoreFactors = {
  deadlinePressure: number;
  subjectWeight: number;
  weakness: number;
  difficulty: number;
  backlog: number;
};

export type PlannedTask = {
  topicId: string;
  title: string;
  subjectName: string;
  subjectColor: string | null;
  taskDate: string;
  durationMinutes: number;
  priority: number;
  kind: "study" | "revision";
  factors: ScoreFactors;
};

export type PlannerResult = {
  tasks: PlannedTask[];
  daysRemaining: number;
  totalMinutes: number;
  capacityMinutes: number;
  coverage: number; // 0..1 share of topics that fit before the exam
  unscheduled: string[];
  readiness: number; // 0..100
};

export const DAY_MS = 86_400_000;

export function toISODate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function todayISO(): string {
  return toISODate(new Date());
}

export function parseISODate(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((parseISODate(to).getTime() - parseISODate(from).getTime()) / DAY_MS);
}

export function addDays(date: string, days: number): string {
  return toISODate(new Date(parseISODate(date).getTime() + days * DAY_MS));
}

function clamp01(n: number): number {
  return Math.max(0, Math.min(1, n));
}

/** Allowed study-session lengths, shortest to longest. */
export const DURATION_TIERS = [25, 35, 45, 60] as const;

/**
 * Deterministic session length for a topic.
 *
 * Tier index starts from difficulty (1 → 25, 2 → 35, 3 → 45), goes up one tier
 * for weak topics (mastery < 0.4) and one for high-priority topics (score ≥ 0.6),
 * then is capped by the student's daily budget. When the whole syllabus does not
 * fit in the remaining capacity, every session drops one tier so more topics fit.
 */
export function sessionMinutes(
  topic: PlannerTopic,
  opts: { score?: number; dailyMinutes?: number; squeeze?: boolean } = {},
): number {
  let tier = Math.max(0, Math.min(2, Math.round(topic.difficulty) - 1));
  if (topic.mastery < 0.4) tier += 1;
  if ((opts.score ?? 0) >= 0.6) tier += 1;
  if (opts.squeeze) tier -= 1;
  tier = Math.max(0, Math.min(DURATION_TIERS.length - 1, tier));

  let minutes: number = DURATION_TIERS[tier]!;
  const budget = opts.dailyMinutes ?? Infinity;
  while (minutes > budget && tier > 0) {
    tier -= 1;
    minutes = DURATION_TIERS[tier]!;
  }
  return minutes;
}

export function scoreTopic(
  topic: PlannerTopic,
  ctx: { maxWeight: number; daysRemaining: number },
): { score: number; factors: ScoreFactors } {
  const deadlinePressure = clamp01(1 - (ctx.daysRemaining - 1) / 30);
  const subjectWeight = clamp01(topic.subjectWeight / (ctx.maxWeight || 1));
  const weakness = clamp01(1 - topic.mastery);
  const difficulty = clamp01((topic.difficulty - 1) / 2);
  const backlog = clamp01((topic.backlogDays ?? 0) / 3);

  const factors: ScoreFactors = {
    deadlinePressure,
    subjectWeight,
    weakness,
    difficulty,
    backlog,
  };

  let score =
    0.35 * deadlinePressure +
    0.25 * subjectWeight +
    0.25 * weakness +
    0.1 * difficulty +
    0.15 * backlog;

  // Completed work pulls priority down (the "− completed work" term).
  if (topic.completed) score -= 0.35;

  return { score: Math.max(0, Number(score.toFixed(4))), factors };
}

/** Readiness = weighted mastery, discounted by how much of the syllabus fits in time. */
export function computeReadiness(
  topics: Array<{ mastery: number; subjectWeight: number }>,
  coverage: number,
): number {
  if (topics.length === 0) return 0;
  const totalWeight = topics.reduce((s, t) => s + (t.subjectWeight || 1), 0);
  const weightedMastery =
    topics.reduce((s, t) => s + t.mastery * (t.subjectWeight || 1), 0) / (totalWeight || 1);
  return Math.round(clamp01(weightedMastery * 0.75 + coverage * 0.25) * 100);
}

export function buildPlan(input: PlannerInput): PlannerResult {
  const { topics, startDate, targetDate, dailyMinutes } = input;
  const daysRemaining = Math.max(1, daysBetween(startDate, targetDate) + 1);
  const maxWeight = topics.reduce((m, t) => Math.max(m, t.subjectWeight || 1), 1);

  const scored = topics
    .map((topic) => {
      const { score, factors } = scoreTopic(topic, { maxWeight, daysRemaining });
      return { topic, score, factors };
    })
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      // Stable, deterministic tiebreak.
      return a.topic.title.localeCompare(b.topic.title);
    });

  // Day buckets, interleaving subjects so no single day is one subject only.
  const dayCapacity = Array.from({ length: daysRemaining }, () => dailyMinutes);
  const daySubjects = Array.from({ length: daysRemaining }, () => new Set<string>());
  const tasks: PlannedTask[] = [];
  const unscheduled: string[] = [];
  let scheduledTopics = 0;

  const place = (
    entry: { topic: PlannerTopic; score: number; factors: ScoreFactors },
    minutes: number,
    kind: "study" | "revision",
    earliestDay: number,
  ): number => {
    // Pass 1: a day with room that doesn't already hold this subject.
    for (let pass = 0; pass < 2; pass++) {
      for (let d = earliestDay; d < daysRemaining; d++) {
        if (dayCapacity[d]! < minutes) continue;
        if (pass === 0 && daySubjects[d]!.has(entry.topic.subjectId)) continue;
        dayCapacity[d] = dayCapacity[d]! - minutes;
        daySubjects[d]!.add(entry.topic.subjectId);
        tasks.push({
          topicId: entry.topic.id,
          title:
            kind === "revision"
              ? `Revise: ${entry.topic.title}`
              : `Study: ${entry.topic.title}`,
          subjectName: entry.topic.subjectName,
          subjectColor: entry.topic.subjectColor,
          taskDate: addDays(startDate, d),
          durationMinutes: minutes,
          priority: Number((kind === "revision" ? Math.max(0, entry.score - 0.05) : entry.score).toFixed(4)),
          kind,
          factors: entry.factors,
        });
        return d;
      }
    }
    return -1;
  };

  // Squeeze durations one tier when the full-length syllabus would not fit.
  const fullDemand = scored.reduce(
    (s, e) => s + sessionMinutes(e.topic, { score: e.score, dailyMinutes }),
    0,
  );
  const squeeze = fullDemand > daysRemaining * dailyMinutes;

  for (const entry of scored) {
    const minutes = sessionMinutes(entry.topic, { score: entry.score, dailyMinutes, squeeze });
    const day = place(entry, minutes, "study", 0);
    if (day === -1) {
      unscheduled.push(entry.topic.title);
    } else {
      scheduledTopics += 1;
    }
  }

  // Revision pass: strongest-priority weak topics get a second, shorter session later.
  const revisionCandidates = scored
    .filter((e) => !e.topic.completed && e.topic.mastery < 0.7)
    .slice(0, Math.max(1, Math.ceil(scored.length * 0.4)));
  for (const entry of revisionCandidates) {
    const firstDay = tasks.find((t) => t.topicId === entry.topic.id)?.taskDate;
    if (!firstDay) continue;
    const earliest = Math.min(daysRemaining - 1, daysBetween(startDate, firstDay) + 1);
    place(entry, 25, "revision", earliest);
  }

  // Fix priorities cleanly (the inline arithmetic above is normalised here).
  const scoreByTopic = new Map(scored.map((e) => [e.topic.id, e.score]));
  for (const task of tasks) {
    const base = scoreByTopic.get(task.topicId) ?? 0;
    task.priority = Number((task.kind === "revision" ? Math.max(0, base - 0.05) : base).toFixed(4));
  }

  tasks.sort((a, b) => {
    if (a.taskDate !== b.taskDate) return a.taskDate < b.taskDate ? -1 : 1;
    return b.priority - a.priority;
  });

  const totalMinutes = tasks.reduce((s, t) => s + t.durationMinutes, 0);
  const capacityMinutes = daysRemaining * dailyMinutes;
  const coverage = topics.length === 0 ? 0 : scheduledTopics / topics.length;
  const readiness = computeReadiness(
    topics.map((t) => ({ mastery: t.mastery, subjectWeight: t.subjectWeight })),
    coverage,
  );

  return {
    tasks,
    daysRemaining,
    totalMinutes,
    capacityMinutes,
    coverage: Number(coverage.toFixed(3)),
    unscheduled,
    readiness,
  };
}

/** Deterministic fallback copy used whenever the AI reason call fails or is skipped. */
export function fallbackReason(task: PlannedTask, daysRemaining: number): string {
  const bits: string[] = [];
  if (task.factors.weakness > 0.6) bits.push("low mastery");
  if (task.factors.subjectWeight > 0.7) bits.push("high exam weight");
  if (task.factors.backlog > 0) bits.push("missed earlier");
  if (task.factors.difficulty > 0.5) bits.push("hard topic");
  if (bits.length === 0) bits.push("keeps syllabus coverage on track");
  return `${bits.join(", ")} — ${daysRemaining} day${daysRemaining === 1 ? "" : "s"} left.`;
}

/* ------------------------------------------------------------------ *
 * Plan diffing (pure, deterministic — used by Rescue Mode)
 * ------------------------------------------------------------------ */

export type PlanSession = {
  topicId: string | null;
  title: string;
  subjectName?: string | null;
  taskDate: string;
  durationMinutes: number;
  priority: number;
};

export type MovedSession = PlanSession & {
  fromDate: string;
  toDate: string;
  fromPriority: number;
  toPriority: number;
  dayShift: number;
};

export type PlanDiffResult = {
  added: PlanSession[];
  moved: MovedSession[];
  dropped: PlanSession[];
  unchanged: number;
};

function sessionKey(s: PlanSession): string {
  return `${s.topicId ?? "none"}::${s.title.trim().toLowerCase()}`;
}

/** Compare two plan session sets. Matching is by topic id + title. */
export function diffPlans(before: PlanSession[], after: PlanSession[]): PlanDiffResult {
  const beforeMap = new Map<string, PlanSession[]>();
  for (const s of before) {
    const key = sessionKey(s);
    const list = beforeMap.get(key);
    if (list) list.push(s);
    else beforeMap.set(key, [s]);
  }

  const added: PlanSession[] = [];
  const moved: MovedSession[] = [];
  let unchanged = 0;

  for (const s of after) {
    const key = sessionKey(s);
    const list = beforeMap.get(key);
    const prev = list?.shift();
    if (list && list.length === 0) beforeMap.delete(key);
    if (!prev) {
      added.push(s);
      continue;
    }
    const priorityShift = Math.abs(Number(s.priority) - Number(prev.priority));
    if (prev.taskDate !== s.taskDate || priorityShift >= 0.05) {
      moved.push({
        ...s,
        fromDate: prev.taskDate,
        toDate: s.taskDate,
        fromPriority: Number(prev.priority),
        toPriority: Number(s.priority),
        dayShift: daysBetween(prev.taskDate, s.taskDate),
      });
    } else {
      unchanged += 1;
    }
  }

  const dropped: PlanSession[] = [];
  for (const list of beforeMap.values()) dropped.push(...list);

  return { added, moved, dropped, unchanged };
}
