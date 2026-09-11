/**
 * Server-only domain logic for AI StudentOS.
 * Imported exclusively by src/lib/studentos.functions.ts handlers.
 */
import { createClient } from "@supabase/supabase-js";

import type { Database } from "@/integrations/supabase/types";
import { aiJson } from "./ai.server";
import {
  addDays,
  buildPlan,
  computeReadiness,
  daysBetween,
  diffPlans,
  fallbackReason,
  todayISO,
  type PlanDiffResult,
  type PlannedTask,
  type PlannerTopic,
  type PlanSession,
} from "./planner";


export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };

export const DEMO_USER_ID = "11111111-1111-4111-8111-111111111111";

export function db() {
  const url = process.env["SUPABASE_URL"] ?? process.env["VITE_SUPABASE_URL"];
  const key =
    process.env["SUPABASE_PUBLISHABLE_KEY"] ??
    process.env["VITE_SUPABASE_PUBLISHABLE_KEY"] ??
    process.env["SUPABASE_ANON_KEY"];
  if (!url || !key) throw new Error("Supabase environment variables are missing");
  return createClient<Database>(url, key, {
    auth: { storage: undefined, persistSession: false, autoRefreshToken: false },
    global: {
      fetch: (input, init) => {
        const headers = new Headers(init?.headers);
        if (key.startsWith("sb_") && headers.get("Authorization") === `Bearer ${key}`) {
          headers.delete("Authorization");
        }
        headers.set("apikey", key);
        return fetch(input, { ...init, headers });
      },
    },
  });
}

type ParsedSubject = { name: string; weight: number; topics: ParsedTopic[] };
type ParsedTopic = { title: string; unit: string | null; difficulty: number };

const COLORS = ["#5EE6C1", "#7CA9FF", "#FFB562", "#FF7A93", "#C08CFF", "#61D9F5"];

/* ------------------------------------------------------------------ *
 * AI #1 — syllabus parser (deterministic fallback: line splitting)
 * ------------------------------------------------------------------ */

function fallbackParseSyllabus(subjects: Array<{ name: string; raw: string }>): ParsedSubject[] {
  return subjects.map((s, i) => ({
    name: s.name,
    weight: 1,
    topics: s.raw
      .split(/\r?\n|[;•]|(?:,\s)/)
      .map((line) => line.replace(/^\s*(?:[-*\d.)]+)\s*/, "").trim())
      .filter((line) => line.length > 1)
      .slice(0, 14)
      .map((title) => ({
        title: title.slice(0, 120),
        unit: `Unit ${i + 1}`,
        difficulty: title.length > 45 ? 3 : 2,
      })),
  }));
}

export async function parseSyllabus(
  subjects: Array<{ name: string; raw: string }>,
): Promise<{ subjects: ParsedSubject[]; degraded: boolean }> {
  const fallback = fallbackParseSyllabus(subjects);
  const { value, degraded } = await aiJson<ParsedSubject[]>({
    system:
      "You are the syllabus parser inside an academic planning system. Convert raw syllabus text into clean, atomic, studyable topics. " +
      "Each topic must be a specific concept a student can study in one sitting, not a whole chapter. " +
      'Return JSON: {"subjects":[{"name":string,"weight":number 0.5-2,"topics":[{"title":string,"unit":string,"difficulty":1|2|3}]}]}. ' +
      "Keep subject names exactly as provided. Max 14 topics per subject.",
    user: JSON.stringify({ subjects }),
    fallback,
    validate: (raw) => {
      const parsed = (raw as { subjects?: unknown }).subjects;
      if (!Array.isArray(parsed) || parsed.length === 0) throw new Error("no subjects");
      return parsed.map((s, i) => {
        const sub = s as Partial<ParsedSubject>;
        const topics = Array.isArray(sub.topics) ? sub.topics : [];
        if (topics.length === 0) throw new Error("empty topics");
        return {
          name: String(sub.name ?? subjects[i]?.name ?? `Subject ${i + 1}`),
          weight: Math.min(2, Math.max(0.5, Number(sub.weight) || 1)),
          topics: topics.slice(0, 14).map((t) => {
            const topic = t as Partial<ParsedTopic>;
            return {
              title: String(topic.title ?? "Topic").slice(0, 120),
              unit: topic.unit ? String(topic.unit).slice(0, 60) : null,
              difficulty: Math.min(3, Math.max(1, Math.round(Number(topic.difficulty) || 2))),
            };
          }),
        };
      });
    },
  });
  return { subjects: value, degraded };
}

/* ------------------------------------------------------------------ *
 * Goal creation
 * ------------------------------------------------------------------ */

export async function createGoal(input: {
  title: string;
  targetDate: string;
  dailyMinutes: number;
  subjects: Array<{ name: string; raw: string }>;
}) {
  const supabase = db();

  await supabase
    .from("goals")
    .update({ status: "archived" })
    .eq("user_id", DEMO_USER_ID)
    .eq("status", "active");

  const { data: goal, error } = await supabase
    .from("goals")
    .insert({
      user_id: DEMO_USER_ID,
      title: input.title,
      target_date: input.targetDate,
      daily_minutes: input.dailyMinutes,
      goal_type: "exam",
      status: "active",
    })
    .select()
    .single();
  if (error || !goal) throw new Error(error?.message ?? "Could not create goal");

  const { subjects, degraded } = await parseSyllabus(input.subjects);

  for (const [i, subject] of subjects.entries()) {
    const { data: subjectRow, error: subjectError } = await supabase
      .from("subjects")
      .insert({
        goal_id: goal.id,
        name: subject.name,
        weight: subject.weight,
        color: COLORS[i % COLORS.length]!,
      })
      .select()
      .single();
    if (subjectError || !subjectRow) throw new Error(subjectError?.message ?? "subject insert");

    const topicRows = subject.topics.map((t) => ({
      subject_id: subjectRow.id,
      title: t.title,
      unit: t.unit,
      difficulty: t.difficulty,
      mastery: 0,
    }));
    if (topicRows.length > 0) {
      const { error: topicError } = await supabase.from("topics").insert(topicRows);
      if (topicError) throw new Error(topicError.message);
    }
  }

  await logEvent("goal_created", {
    goal_id: goal.id,
    title: goal.title,
    subjects: subjects.length,
    topics: subjects.reduce((s, x) => s + x.topics.length, 0),
    ai_degraded: degraded,
  });

  return { goalId: goal.id, degraded, subjects: subjects.length };
}

export async function logEvent(type: string, payload: Record<string, unknown>) {
  await db()
    .from("plan_events")
    .insert({ user_id: DEMO_USER_ID, type, payload: payload as never });
}

/* ------------------------------------------------------------------ *
 * Plan generation (deterministic scheduler + AI reasons)
 * ------------------------------------------------------------------ */

async function loadGoalContext(goalId?: string) {
  const supabase = db();
  const goalQuery = supabase
    .from("goals")
    .select("*")
    .eq("user_id", DEMO_USER_ID)
    .order("created_at", { ascending: false })
    .limit(1);
  const { data: goals } = goalId
    ? await supabase.from("goals").select("*").eq("id", goalId).limit(1)
    : await goalQuery.eq("status", "active");
  const goal = goals?.[0];
  if (!goal) return null;

  const { data: subjects } = await supabase.from("subjects").select("*").eq("goal_id", goal.id);
  const subjectIds = (subjects ?? []).map((s) => s.id);
  const { data: topics } = subjectIds.length
    ? await supabase.from("topics").select("*").in("subject_id", subjectIds)
    : { data: [] as Database["public"]["Tables"]["topics"]["Row"][] };

  // Plans belonging to this goal (newest first) — used to scope tasks to this goal only.
  const { data: goalPlans } = await supabase
    .from("plans")
    .select("id, version")
    .eq("user_id", DEMO_USER_ID)
    .eq("goal_id", goal.id)
    .order("version", { ascending: false });
  const planIds = new Set((goalPlans ?? []).map((p) => p.id));
  const latestPlanId = goalPlans?.[0]?.id ?? null;

  const topicIds = new Set((topics ?? []).map((t) => t.id));
  const { data: allTasks } = await supabase
    .from("tasks")
    .select("*")
    .eq("user_id", DEMO_USER_ID)
    .order("task_date", { ascending: true });

  // Only tasks that belong to this goal: linked to one of its plans, or (for
  // legacy rows without a plan reference) to one of its topics.
  const tasks = (allTasks ?? []).filter((t) =>
    t.plan_id ? planIds.has(t.plan_id) : t.topic_id != null && topicIds.has(t.topic_id),
  );

  return {
    goal,
    subjects: subjects ?? [],
    topics: topics ?? [],
    tasks,
    latestPlanId,
  };
}

export type PlanGenerationResult = {
  planId: string;
  version: number;
  readiness: number;
  taskCount: number;
  degraded: boolean;
};

async function aiTaskReasons(
  tasks: PlannedTask[],
  daysRemaining: number,
): Promise<{ reasons: string[]; degraded: boolean }> {
  const fallback = tasks.map((t) => fallbackReason(t, daysRemaining));
  if (tasks.length === 0) return { reasons: fallback, degraded: false };

  const payload = tasks.slice(0, 40).map((t, i) => ({
    i,
    topic: t.title,
    subject: t.subjectName,
    date: t.taskDate,
    minutes: t.durationMinutes,
    factors: t.factors,
  }));

  const { value, degraded } = await aiJson<string[]>({
    system:
      "You explain a study schedule that was already computed by a deterministic priority engine. " +
      "You must NOT reorder or judge the schedule — only explain, in one short sentence (max 14 words), why each task sits where it does, " +
      'citing its factors (weakness, exam weight, backlog, difficulty, deadline). Return JSON: {"reasons":[{"i":number,"why":string}]}',
    user: JSON.stringify({ daysRemaining, tasks: payload }),
    fallback,
    timeoutMs: 20_000,
    validate: (raw) => {
      const list = (raw as { reasons?: unknown }).reasons;
      if (!Array.isArray(list)) throw new Error("bad reasons");
      const out = [...fallback];
      for (const item of list) {
        const r = item as { i?: number; why?: string };
        if (typeof r.i === "number" && typeof r.why === "string" && out[r.i] !== undefined) {
          out[r.i] = r.why.slice(0, 160);
        }
      }
      return out;
    },
  });

  return { reasons: value, degraded };
}

export async function generatePlan(opts: {
  goalId?: string;
  rescue?: boolean;
}): Promise<
  PlanGenerationResult & { summary: string; changes: string[]; diff: PlanDiffResult }
> {
  const supabase = db();
  const ctx = await loadGoalContext(opts.goalId);
  if (!ctx) throw new Error("No active goal found");
  const { goal, subjects, topics, tasks } = ctx;

  const today = todayISO();
  const subjectById = new Map(subjects.map((s) => [s.id, s]));

  const doneTopicIds = new Set(
    tasks.filter((t) => t.status === "done" && t.topic_id).map((t) => t.topic_id as string),
  );
  const backlogByTopic = new Map<string, number>();
  for (const task of tasks) {
    const overdue = task.status === "missed" || (task.status === "pending" && task.task_date < today);
    if (!overdue || !task.topic_id) continue;
    const age = Math.max(1, daysBetween(task.task_date, today));
    backlogByTopic.set(task.topic_id, Math.max(backlogByTopic.get(task.topic_id) ?? 0, age));
  }

  const plannerTopics: PlannerTopic[] = topics.map((t) => {
    const subject = subjectById.get(t.subject_id ?? "");
    return {
      id: t.id,
      title: t.title,
      unit: t.unit,
      difficulty: t.difficulty,
      mastery: Number(t.mastery ?? 0),
      subjectId: t.subject_id ?? "none",
      subjectName: subject?.name ?? "General",
      subjectWeight: Number(subject?.weight ?? 1),
      subjectColor: subject?.color ?? null,
      backlogDays: backlogByTopic.get(t.id) ?? 0,
      completed: doneTopicIds.has(t.id) && Number(t.mastery ?? 0) >= 0.5,
    };
  });

  const startDate = today > goal.target_date ? goal.target_date : today;
  const result = buildPlan({
    topics: plannerTopics,
    startDate,
    targetDate: goal.target_date,
    dailyMinutes: goal.daily_minutes,
  });

  // Previous plan stats (for the rescue diff)
  const { data: previousPlans } = await supabase
    .from("plans")
    .select("*")
    .eq("user_id", DEMO_USER_ID)
    .eq("goal_id", goal.id)
    .order("version", { ascending: false });
  const previousPlan = previousPlans?.[0];
  const version = (previousPlan?.version ?? 0) + 1;

  // "Before" snapshot: sessions the current plan still had outstanding.
  // Live rows are the source of truth; the stored plan_data snapshot is the fallback.
  const liveBefore: PlanSession[] = tasks
    .filter((t) => t.status !== "done")
    .map((t) => ({
      topicId: t.topic_id,
      title: t.title,
      taskDate: t.task_date,
      durationMinutes: t.duration_minutes,
      priority: Number(t.priority ?? 0),
    }));
  const storedSessions = (previousPlan?.plan_data as { sessions?: PlanSession[] } | null)?.sessions;
  const beforeSessions: PlanSession[] =
    liveBefore.length > 0 ? liveBefore : Array.isArray(storedSessions) ? storedSessions : [];



  const missedCount = tasks.filter(
    (t) => t.status === "missed" || (t.status === "pending" && t.task_date < today),
  ).length;
  const doneCount = tasks.filter((t) => t.status === "done").length;

  const { reasons, degraded: reasonsDegraded } = await aiTaskReasons(
    result.tasks,
    result.daysRemaining,
  );

  // Narrative
  let summary =
    version === 1
      ? `${result.tasks.length} sessions across ${result.daysRemaining} days, weakest and heaviest-weight topics first.`
      : `Rescue plan v${version}: ${missedCount} missed sessions absorbed, ${result.tasks.length} sessions re-sequenced across ${result.daysRemaining} remaining days.`;
  let changes: string[] = [];
  let narrationDegraded = false;

  if (opts.rescue) {
    const deterministicChanges = [
      `${missedCount} overdue session${missedCount === 1 ? "" : "s"} pulled forward with higher backlog priority.`,
      `${result.tasks.length} sessions repacked into ${result.daysRemaining} day${result.daysRemaining === 1 ? "" : "s"} at ${goal.daily_minutes} min/day.`,
      result.unscheduled.length > 0
        ? `${result.unscheduled.length} low-value topic${result.unscheduled.length === 1 ? "" : "s"} dropped — not enough time left.`
        : "All remaining topics still fit before the exam.",
      `Readiness projection updated to ${result.readiness}%.`,
    ];

    const narration = await aiJson<{ summary: string; changes: string[] }>({
      system:
        "You are the Rescue Mode narrator of an academic planning system. A deterministic engine already produced the revised schedule. " +
        "Explain to a stressed student, calmly and concretely, what changed and why. No motivational fluff, no emojis. " +
        'Return JSON: {"summary": string (max 240 chars), "changes": [string, ...3-5 items, each max 120 chars]}',
      user: JSON.stringify({
        missedSessions: missedCount,
        completedSessions: doneCount,
        daysRemaining: result.daysRemaining,
        dailyMinutes: goal.daily_minutes,
        newSessionCount: result.tasks.length,
        droppedTopics: result.unscheduled.slice(0, 8),
        readinessBefore: previousPlan?.confidence ?? null,
        readinessAfter: result.readiness,
        topPriorities: result.tasks.slice(0, 6).map((t) => t.title),
      }),
      fallback: { summary, changes: deterministicChanges },
      timeoutMs: 20_000,
      validate: (raw) => {
        const v = raw as { summary?: unknown; changes?: unknown };
        if (typeof v.summary !== "string" || !Array.isArray(v.changes) || v.changes.length === 0) {
          throw new Error("bad narration");
        }
        return {
          summary: v.summary.slice(0, 300),
          changes: v.changes.slice(0, 5).map((c) => String(c).slice(0, 160)),
        };
      },
    });
    summary = narration.value.summary;
    changes = narration.value.changes;
    narrationDegraded = narration.degraded;
  }

  // Replace future/pending tasks only — completed history is preserved.
  await supabase
    .from("tasks")
    .delete()
    .eq("user_id", DEMO_USER_ID)
    .eq("status", "pending")
    .gte("task_date", today);
  if (opts.rescue) {
    await supabase
      .from("tasks")
      .update({ status: "missed" })
      .eq("user_id", DEMO_USER_ID)
      .eq("status", "pending")
      .lt("task_date", today);
  }

  const afterSessions: PlanSession[] = result.tasks.map((t) => ({
    topicId: t.topicId,
    title: t.title,
    subjectName: t.subjectName,
    taskDate: t.taskDate,
    durationMinutes: t.durationMinutes,
    priority: Number(t.priority),
  }));
  const diff = diffPlans(beforeSessions, afterSessions);
  const droppedWithTopics: PlanSession[] = [
    ...diff.dropped,
    ...result.unscheduled
      .filter((title) => !diff.dropped.some((d) => d.title === title))
      .map((title) => ({
        topicId: null,
        title,
        taskDate: "",
        durationMinutes: 0,
        priority: 0,
      })),
  ];
  const storedDiff = { ...diff, dropped: droppedWithTopics };

  const { data: planRow, error: planError } = await supabase
    .from("plans")
    .insert({
      user_id: DEMO_USER_ID,
      goal_id: goal.id,
      version,
      summary,
      confidence: result.readiness / 100,
      plan_data: {
        kind: opts.rescue ? "rescue" : "initial",
        changes,
        readiness: result.readiness,
        readinessBefore:
          previousPlan?.confidence != null ? Math.round(Number(previousPlan.confidence) * 100) : null,
        coverage: result.coverage,
        totalMinutes: result.totalMinutes,
        capacityMinutes: result.capacityMinutes,
        daysRemaining: result.daysRemaining,
        missedAtGeneration: missedCount,
        completedAtGeneration: doneCount,
        droppedTopics: result.unscheduled,
        sessionCount: result.tasks.length,
        sessions: afterSessions,
        diff: storedDiff,
      } as unknown as never,
    })
    .select()
    .single();

  if (planError || !planRow) throw new Error(planError?.message ?? "plan insert failed");

  const taskRows = result.tasks.map((t, i) => ({
    user_id: DEMO_USER_ID,
    topic_id: t.topicId,
    plan_id: planRow.id,
    title: t.title,
    task_date: t.taskDate,
    duration_minutes: t.durationMinutes,
    priority: t.priority,
    reason: reasons[i] ?? fallbackReason(t, result.daysRemaining),
    status: "pending",
  }));
  if (taskRows.length > 0) {
    const { error: taskError } = await supabase.from("tasks").insert(taskRows);
    if (taskError) throw new Error(taskError.message);
  }

  await logEvent(opts.rescue ? "rescue" : "plan_generated", {
    plan_id: planRow.id,
    version,
    readiness: result.readiness,
    sessions: taskRows.length,
    missed: missedCount,
    summary,
    changes,
  });

  return {
    planId: planRow.id,
    version,
    readiness: result.readiness,
    taskCount: taskRows.length,
    degraded: reasonsDegraded || narrationDegraded,
    summary,
    changes,
    diff: storedDiff,
  };
}

/* ------------------------------------------------------------------ *
 * Plan diff (Rescue result view)
 * ------------------------------------------------------------------ */

export type PlanDiffView = {
  planId: string;
  version: number;
  kind: string;
  summary: string;
  changes: string[];
  confidence: number;
  readinessBefore: number | null;
  readinessAfter: number;
  sessionCount: number;
  daysRemaining: number;
  generatedAt: string;
  diff: PlanDiffResult | null;
};

export async function getPlanDiff(planId: string): Promise<PlanDiffView | null> {
  const supabase = db();
  const { data: plan } = await supabase
    .from("plans")
    .select("*")
    .eq("user_id", DEMO_USER_ID)
    .eq("id", planId)
    .maybeSingle();
  if (!plan) return null;

  const meta = (plan.plan_data ?? {}) as {
    kind?: string;
    changes?: string[];
    readiness?: number;
    readinessBefore?: number | null;
    daysRemaining?: number;
    sessionCount?: number;
    diff?: PlanDiffResult;
  };

  return {
    planId: plan.id,
    version: plan.version,
    kind: meta.kind ?? "initial",
    summary: plan.summary ?? "",
    changes: Array.isArray(meta.changes) ? meta.changes : [],
    confidence: Math.round(Number(plan.confidence ?? 0) * 100),
    readinessBefore: meta.readinessBefore ?? null,
    readinessAfter: meta.readiness ?? Math.round(Number(plan.confidence ?? 0) * 100),
    sessionCount: meta.sessionCount ?? 0,
    daysRemaining: meta.daysRemaining ?? 0,
    generatedAt: plan.generated_at,
    diff: meta.diff ?? null,
  };
}


/* ------------------------------------------------------------------ *
 * Task lifecycle (derived from plan_events — no schema change)
 *
 * DB status stays pending / done / missed. The richer study-loop stage is
 * derived from study_session_* and quiz_completed events keyed by task_id.
 * ------------------------------------------------------------------ */

export type TaskStage = "pending" | "in_progress" | "studied" | "complete" | "missed";
export type PriorityLabel = "high" | "medium" | "low";

type LifecycleInfo = {
  startedAt?: string;
  completedAt?: string;
  quizzedAt?: string;
  studiedMinutes?: number;
};

const LIFECYCLE_EVENT_TYPES = ["study_session_started", "study_session_completed", "quiz_completed"];

function foldLifecycle(
  events: Array<{ type: string; created_at: string; payload: unknown }>,
): Map<string, LifecycleInfo> {
  const map = new Map<string, LifecycleInfo>();
  for (const e of events) {
    const payload = e.payload as { task_id?: string; studied_minutes?: number } | null;
    const taskId = payload?.task_id;
    if (!taskId) continue;
    const info = map.get(taskId) ?? {};
    if (e.type === "study_session_started") info.startedAt = e.created_at;
    else if (e.type === "study_session_completed") {
      info.completedAt = e.created_at;
      info.studiedMinutes = Number(payload?.studied_minutes ?? 0);
    } else if (e.type === "quiz_completed") info.quizzedAt = e.created_at;
    map.set(taskId, info);
  }
  return map;
}

async function loadLifecycle(taskId?: string): Promise<Map<string, LifecycleInfo>> {
  let query = db()
    .from("plan_events")
    .select("type, created_at, payload")
    .eq("user_id", DEMO_USER_ID)
    .in("type", LIFECYCLE_EVENT_TYPES)
    .order("created_at", { ascending: true })
    .limit(1000);
  if (taskId) query = query.eq("payload->>task_id", taskId);
  const { data } = await query;
  return foldLifecycle(data ?? []);
}

export function deriveStage(status: string, info?: LifecycleInfo): TaskStage {
  if (status === "missed") return "missed";
  if (status === "pending") return info?.startedAt ? "in_progress" : "pending";
  // done: a finished study session without a quiz afterwards is "studied".
  if (info?.completedAt && !(info.quizzedAt && info.quizzedAt >= info.completedAt)) {
    return "studied";
  }
  return "complete";
}

export function priorityLabel(priority: number): PriorityLabel {
  if (priority >= 0.6) return "high";
  if (priority >= 0.4) return "medium";
  return "low";
}

/* ------------------------------------------------------------------ *
 * Dashboard
 * ------------------------------------------------------------------ */

export async function getDashboard() {
  const ctx = await loadGoalContext();
  if (!ctx) return null;
  const supabase = db();
  const { goal, subjects, topics, tasks, latestPlanId } = ctx;
  const today = todayISO();

  const [{ data: plans }, { data: events }, lifecycle] = await Promise.all([
    supabase
      .from("plans")
      .select("*")
      .eq("user_id", DEMO_USER_ID)
      .eq("goal_id", goal.id)
      .order("version", { ascending: false }),
    supabase
      .from("plan_events")
      .select("*")
      .eq("user_id", DEMO_USER_ID)
      .order("created_at", { ascending: false })
      .limit(25),
    loadLifecycle(),
  ]);

  const subjectById = new Map(subjects.map((s) => [s.id, s]));
  const topicById = new Map(topics.map((t) => [t.id, t]));

  const decorate = (t: (typeof tasks)[number]) => {
    const topic = t.topic_id ? topicById.get(t.topic_id) : undefined;
    const subject = topic?.subject_id ? subjectById.get(topic.subject_id) : undefined;
    const info = lifecycle.get(t.id);
    return {
      id: t.id,
      title: t.title,
      topicTitle: topic?.title ?? null,
      taskDate: t.task_date,
      durationMinutes: t.duration_minutes,
      priority: Number(t.priority),
      priorityLabel: priorityLabel(Number(t.priority)),
      reason: t.reason,
      status: t.status,
      stage: deriveStage(t.status, info),
      studiedMinutes: info?.studiedMinutes ?? null,
      topicId: t.topic_id,
      planId: t.plan_id,
      subjectName: subject?.name ?? "General",
      subjectColor: subject?.color ?? null,
      mastery: Number(topic?.mastery ?? 0),
    };
  };

  const decorated = tasks.map(decorate);
  // Only the current plan version's sessions drive the lists and counters.
  const currentPlanTasks = latestPlanId
    ? decorated.filter((t) => t.planId === latestPlanId)
    : decorated;
  const all = currentPlanTasks.length ? currentPlanTasks : decorated;
  const todayTasks = all
    .filter((t) => t.taskDate === today)
    .sort((a, b) => b.priority - a.priority);
  const overdue = all
    .filter((t) => t.taskDate < today && t.status !== "done")
    .sort((a, b) => a.taskDate.localeCompare(b.taskDate));
  const upcoming = all
    .filter((t) => t.taskDate > today && t.status === "pending")
    .slice(0, 40);

  const totalWeight = subjects.reduce((s, x) => s + Number(x.weight), 0) || 1;
  const readiness = computeReadiness(
    topics.map((t) => ({
      mastery: Number(t.mastery ?? 0),
      subjectWeight: Number(subjectById.get(t.subject_id ?? "")?.weight ?? 1),
    })),
    plans?.[0]?.plan_data && typeof plans[0].plan_data === "object"
      ? Number((plans[0].plan_data as { coverage?: number }).coverage ?? 1)
      : 1,
  );

  const doneCount = all.filter((t) => t.status === "done").length;
  const overdueIds = new Set(overdue.map((t) => t.id));
  const missedCount = all.filter(
    (t) => t.status === "missed" || overdueIds.has(t.id),
  ).length;

  return {
    goal: {
      id: goal.id,
      title: goal.title,
      targetDate: goal.target_date,
      dailyMinutes: goal.daily_minutes,
      daysRemaining: Math.max(0, daysBetween(today, goal.target_date)),
    },
    readiness,
    stats: {
      total: all.length,
      done: doneCount,
      missed: missedCount,
      pending: all.filter((t) => t.status === "pending").length,
      progress: all.length ? Math.round((doneCount / all.length) * 100) : 0,
      minutesToday: todayTasks
        .filter((t) => t.status === "pending")
        .reduce((s, t) => s + t.durationMinutes, 0),
    },
    todayTasks,
    overdue,
    upcoming,
    subjects: subjects.map((s) => {
      const subjectTopics = topics.filter((t) => t.subject_id === s.id);
      const mastery =
        subjectTopics.length === 0
          ? 0
          : subjectTopics.reduce((sum, t) => sum + Number(t.mastery ?? 0), 0) / subjectTopics.length;
      return {
        id: s.id,
        name: s.name,
        color: s.color,
        weight: Number(s.weight),
        weightShare: Math.round((Number(s.weight) / totalWeight) * 100),
        mastery: Math.round(mastery * 100),
        topics: subjectTopics
          .map((t) => ({
            id: t.id,
            title: t.title,
            unit: t.unit,
            difficulty: t.difficulty,
            mastery: Math.round(Number(t.mastery ?? 0) * 100),
          }))
          .sort((a, b) => a.mastery - b.mastery),
      };
    }),
    plans: (plans ?? []).map((p) => ({
      id: p.id,
      version: p.version,
      summary: p.summary,
      confidence: p.confidence == null ? null : Math.round(Number(p.confidence) * 100),
      generatedAt: p.generated_at,
      data: p.plan_data as Record<string, JsonValue> | null,
    })),
    events: (events ?? []).map((e) => ({
      id: e.id,
      type: e.type,
      createdAt: e.created_at,
      payload: e.payload as Record<string, JsonValue> | null,
    })),
    needsRescue: overdue.length >= 2 || missedCount >= 2,
  };
}

export type DashboardData = NonNullable<Awaited<ReturnType<typeof getDashboard>>>;

/* ------------------------------------------------------------------ *
 * Task state + demo helpers
 * ------------------------------------------------------------------ */

/** Completing a study session nudges mastery upward (quizzes move it far more). */
async function nudgeMastery(topicId: string, delta = 0.12) {
  const supabase = db();
  const { data: topic } = await supabase.from("topics").select("mastery").eq("id", topicId).single();
  const before = Number(topic?.mastery ?? 0);
  const after = Math.min(1, Number((before + delta).toFixed(3)));
  await supabase.from("topics").update({ mastery: after }).eq("id", topicId);
  return { before, after };
}

export async function updateTaskStatus(taskId: string, status: "done" | "missed" | "pending") {
  const supabase = db();
  const { data: task, error } = await supabase
    .from("tasks")
    .update({ status })
    .eq("id", taskId)
    .eq("user_id", DEMO_USER_ID)
    .select()
    .single();
  if (error || !task) throw new Error(error?.message ?? "Task update failed");

  if (status === "done" && task.topic_id) {
    await nudgeMastery(task.topic_id);
  }

  await logEvent(status === "done" ? "task_completed" : `task_${status}`, {
    task_id: task.id,
    title: task.title,
  });
  return { id: task.id, status: task.status };
}

/* ------------------------------------------------------------------ *
 * Study sessions (client-side timer; server records start / finish)
 * ------------------------------------------------------------------ */

async function loadTaskBundle(taskId: string) {
  const supabase = db();
  const { data: task } = await supabase
    .from("tasks")
    .select("*")
    .eq("id", taskId)
    .eq("user_id", DEMO_USER_ID)
    .single();
  if (!task) throw new Error("Task not found");

  const { data: topic } = task.topic_id
    ? await supabase.from("topics").select("*").eq("id", task.topic_id).single()
    : { data: null };
  const { data: subject } = topic?.subject_id
    ? await supabase.from("subjects").select("*").eq("id", topic.subject_id).single()
    : { data: null };
  const { data: goal } = subject?.goal_id
    ? await supabase.from("goals").select("*").eq("id", subject.goal_id).single()
    : { data: null };

  return { task, topic, subject, goal };
}

export async function getStudySession(taskId: string) {
  const [{ task, topic, subject, goal }, lifecycle] = await Promise.all([
    loadTaskBundle(taskId),
    loadLifecycle(taskId),
  ]);
  const info = lifecycle.get(task.id);
  const cleanTitle = task.title.replace(/^(study|revise):\s*/i, "");

  return {
    task: {
      id: task.id,
      title: task.title,
      topicTitle: topic?.title ?? cleanTitle,
      taskDate: task.task_date,
      durationMinutes: task.duration_minutes,
      priority: Number(task.priority),
      priorityLabel: priorityLabel(Number(task.priority)),
      reason: task.reason,
      status: task.status,
      stage: deriveStage(task.status, info),
      topicId: task.topic_id,
      kind: /^revise:/i.test(task.title) ? ("revision" as const) : ("study" as const),
    },
    topic: topic
      ? {
          id: topic.id,
          title: topic.title,
          unit: topic.unit,
          difficulty: topic.difficulty,
          mastery: Math.round(Number(topic.mastery ?? 0) * 100),
        }
      : null,
    subject: subject ? { id: subject.id, name: subject.name, color: subject.color } : null,
    goal: goal
      ? {
          id: goal.id,
          title: goal.title,
          targetDate: goal.target_date,
          dailyMinutes: goal.daily_minutes,
          daysRemaining: Math.max(0, daysBetween(todayISO(), goal.target_date)),
        }
      : null,
    session: {
      startedAt: info?.startedAt ?? null,
      completedAt: info?.completedAt ?? null,
      studiedMinutes: info?.studiedMinutes ?? null,
    },
  };
}

export type StudySessionData = Awaited<ReturnType<typeof getStudySession>>;

/** Idempotent: records the start of a study session (no-op if one is already running). */
export async function startStudySession(taskId: string) {
  const [{ task }, lifecycle] = await Promise.all([loadTaskBundle(taskId), loadLifecycle(taskId)]);
  const info = lifecycle.get(task.id);
  const alreadyRunning = !!info?.startedAt && (!info.completedAt || info.completedAt < info.startedAt);
  if (!alreadyRunning) {
    await logEvent("study_session_started", {
      task_id: task.id,
      topic_id: task.topic_id,
      title: task.title,
      planned_minutes: task.duration_minutes,
    });
  }
  return { taskId: task.id, stage: "in_progress" as TaskStage, startedAt: info?.startedAt ?? new Date().toISOString() };
}

/** Marks the task done, nudges mastery once, and records the finished session. */
export async function completeStudySession(input: { taskId: string; studiedSeconds: number }) {
  const supabase = db();
  const { task, topic } = await loadTaskBundle(input.taskId);
  const wasDone = task.status === "done";
  const studiedMinutes = Math.max(1, Math.round(Math.max(0, input.studiedSeconds) / 60));
  const finishedEarly = studiedMinutes < task.duration_minutes;

  if (!wasDone) {
    const { error } = await supabase
      .from("tasks")
      .update({ status: "done" })
      .eq("id", task.id)
      .eq("user_id", DEMO_USER_ID);
    if (error) throw new Error(error.message);
  }

  let masteryBefore = Math.round(Number(topic?.mastery ?? 0) * 100);
  let masteryAfter = masteryBefore;
  if (!wasDone && task.topic_id) {
    const nudge = await nudgeMastery(task.topic_id);
    masteryBefore = Math.round(nudge.before * 100);
    masteryAfter = Math.round(nudge.after * 100);
  }

  await logEvent("study_session_completed", {
    task_id: task.id,
    topic_id: task.topic_id,
    title: task.title,
    planned_minutes: task.duration_minutes,
    studied_minutes: studiedMinutes,
    finished_early: finishedEarly,
  });

  return {
    taskId: task.id,
    topicId: task.topic_id,
    title: task.title,
    topicTitle: topic?.title ?? task.title.replace(/^(study|revise):\s*/i, ""),
    plannedMinutes: task.duration_minutes,
    studiedMinutes,
    finishedEarly,
    masteryBefore,
    masteryAfter,
    stage: "studied" as TaskStage,
  };
}

export type StudyCompletion = Awaited<ReturnType<typeof completeStudySession>>;

function fallbackObjectives(input: {
  topicTitle: string;
  unit: string | null;
  difficulty: number;
  reason: string | null;
}): string[] {
  const items = [
    `Explain the core idea of "${input.topicTitle}" in your own words, without notes.`,
    input.unit
      ? `Place it inside ${input.unit}: what comes before it and what builds on it.`
      : `List the two or three definitions or formulas everything else depends on.`,
    input.difficulty >= 3
      ? "Work through two exam-style problems step by step, checking each step."
      : "Solve one standard practice problem end to end.",
    "Write a five-line summary you could revise from the night before the exam.",
  ];
  return items;
}

/** AI #5 — study objectives for a session (Gemini writes copy; deterministic fallback). */
export async function getStudyObjectives(taskId: string) {
  const { task, topic, subject } = await loadTaskBundle(taskId);
  const topicTitle = topic?.title ?? task.title.replace(/^(study|revise):\s*/i, "");
  const fallback = fallbackObjectives({
    topicTitle,
    unit: topic?.unit ?? null,
    difficulty: topic?.difficulty ?? 2,
    reason: task.reason,
  });

  const { value, degraded } = await aiJson<string[]>({
    system:
      "You coach college students through focused study sessions. Given a topic, write 3-4 concrete, checkable objectives " +
      "for a single session of the given length (things the student should be able to DO by the end). No fluff, no emojis, max 110 chars each. " +
      'Return JSON: {"objectives":[string, ...]}',
    user: JSON.stringify({
      subject: subject?.name ?? "General",
      topic: topicTitle,
      unit: topic?.unit ?? null,
      difficulty: topic?.difficulty ?? 2,
      masteryPercent: Math.round(Number(topic?.mastery ?? 0) * 100),
      minutes: task.duration_minutes,
      whyNow: task.reason,
      revision: /^revise:/i.test(task.title),
    }),
    fallback,
    timeoutMs: 8_000,
    validate: (raw) => {
      const list = (raw as { objectives?: unknown }).objectives;
      if (!Array.isArray(list) || list.length === 0) throw new Error("bad objectives");
      const out = list.map((x) => String(x).trim()).filter((x) => x.length > 3).slice(0, 4);
      if (out.length === 0) throw new Error("bad objectives");
      return out;
    },
  });

  return { objectives: value, focus: task.reason, degraded };
}

/** Demo helper: pushes the student "behind schedule" so Rescue Mode has something to fix. */
export async function simulateFallBehind() {
  const supabase = db();
  const today = todayISO();
  const { data: pending } = await supabase
    .from("tasks")
    .select("*")
    .eq("user_id", DEMO_USER_ID)
    .eq("status", "pending")
    .lte("task_date", addDays(today, 1))
    .order("task_date", { ascending: true })
    .limit(4);

  const ids = (pending ?? []).map((t) => t.id);
  if (ids.length === 0) return { missed: 0 };

  await supabase
    .from("tasks")
    .update({ status: "missed", task_date: addDays(today, -1) })
    .in("id", ids);
  await logEvent("fell_behind", { missed: ids.length });
  return { missed: ids.length };
}

/* ------------------------------------------------------------------ *
 * AI #4 — quizzes
 * ------------------------------------------------------------------ */

export type QuizQuestion = {
  question: string;
  options: string[];
  answerIndex: number;
  explanation: string;
};

function fallbackQuiz(topicTitle: string): QuizQuestion[] {
  return [
    {
      question: `Which statement best describes the core idea of "${topicTitle}"?`,
      options: [
        "It is the central concept covered in this unit",
        "It is unrelated to this subject",
        "It only applies outside the syllabus",
        "It has no practical application",
      ],
      answerIndex: 0,
      explanation: "Self-check question generated locally while AI was unavailable.",
    },
    {
      question: `How confident are you explaining "${topicTitle}" without notes?`,
      options: ["Fully confident", "Mostly confident", "Partly confident", "Not confident"],
      answerIndex: 0,
      explanation: "Self-rated confidence is used when AI questions cannot be generated.",
    },
    {
      question: `Can you solve a standard exam problem on "${topicTitle}" in under 10 minutes?`,
      options: ["Yes", "Usually", "Sometimes", "No"],
      answerIndex: 0,
      explanation: "Speed on standard problems is a good proxy for mastery.",
    },
  ];
}

export async function generateQuiz(topicId: string) {
  const supabase = db();
  const { data: topic } = await supabase
    .from("topics")
    .select("*, subjects(name)")
    .eq("id", topicId)
    .single();
  if (!topic) throw new Error("Topic not found");

  const subjectName = (topic as { subjects?: { name?: string } }).subjects?.name ?? "General";
  const { value, degraded } = await aiJson<QuizQuestion[]>({
    system:
      "You write short diagnostic quizzes for college students. Produce exactly 5 multiple-choice questions that test real understanding of the topic " +
      "(not trivia about the syllabus). Exactly 4 options each, exactly one correct. " +
      'Return JSON: {"questions":[{"question":string,"options":[string,string,string,string],"answerIndex":0-3,"explanation":string}]}',
    user: JSON.stringify({
      subject: subjectName,
      topic: topic.title,
      unit: topic.unit,
      difficulty: topic.difficulty,
    }),
    fallback: fallbackQuiz(topic.title),
    timeoutMs: 25_000,
    validate: (raw) => {
      const list = (raw as { questions?: unknown }).questions;
      if (!Array.isArray(list) || list.length === 0) throw new Error("bad quiz");
      return list.slice(0, 5).map((q) => {
        const item = q as Partial<QuizQuestion>;
        const options = Array.isArray(item.options) ? item.options.map(String).slice(0, 4) : [];
        if (options.length !== 4 || typeof item.question !== "string") throw new Error("bad item");
        return {
          question: item.question,
          options,
          answerIndex: Math.min(3, Math.max(0, Number(item.answerIndex) || 0)),
          explanation: String(item.explanation ?? ""),
        };
      });
    },
  });

  return {
    topic: {
      id: topic.id,
      title: topic.title,
      unit: topic.unit,
      subjectName,
      mastery: Math.round(Number(topic.mastery ?? 0) * 100),
    },
    questions: value,
    degraded,
  };
}

export async function submitQuiz(input: {
  topicId: string;
  correct: number;
  total: number;
  /** Task the quiz followed (set when launched from a study session). */
  taskId?: string;
}) {
  const supabase = db();
  const score = input.total > 0 ? input.correct / input.total : 0;

  const { data: topic } = await supabase
    .from("topics")
    .select("mastery, title")
    .eq("id", input.topicId)
    .single();
  const previous = Number(topic?.mastery ?? 0);
  // Exponentially weighted mastery update — deterministic, no AI.
  const updated = Number((previous * 0.6 + score * 0.4).toFixed(3));

  await supabase.from("topics").update({ mastery: updated }).eq("id", input.topicId);
  await supabase.from("quiz_attempts").insert({
    user_id: DEMO_USER_ID,
    topic_id: input.topicId,
    score,
    total_questions: input.total,
    correct_answers: input.correct,
  });
  await logEvent("quiz_completed", {
    topic_id: input.topicId,
    task_id: input.taskId ?? null,
    topic: topic?.title,
    score: Math.round(score * 100),
    mastery_before: Math.round(previous * 100),
    mastery_after: Math.round(updated * 100),
  });

  // "What to study next": earliest pending session in the current plan on a different topic.
  let nextUp: {
    taskId: string;
    title: string;
    subjectName: string;
    subjectColor: string | null;
    taskDate: string;
    durationMinutes: number;
  } | null = null;
  const ctx = await loadGoalContext();
  if (ctx) {
    const subjectById = new Map(ctx.subjects.map((s) => [s.id, s]));
    const topicById = new Map(ctx.topics.map((t) => [t.id, t]));
    const candidates = ctx.tasks
      .filter(
        (t) =>
          t.status === "pending" &&
          t.topic_id !== input.topicId &&
          (!ctx.latestPlanId || t.plan_id === ctx.latestPlanId),
      )
      .sort((a, b) =>
        a.task_date !== b.task_date
          ? a.task_date.localeCompare(b.task_date)
          : Number(b.priority) - Number(a.priority),
      );
    const next = candidates[0];
    if (next) {
      const nextTopic = next.topic_id ? topicById.get(next.topic_id) : undefined;
      const subject = nextTopic?.subject_id ? subjectById.get(nextTopic.subject_id) : undefined;
      nextUp = {
        taskId: next.id,
        title: next.title,
        subjectName: subject?.name ?? "General",
        subjectColor: subject?.color ?? null,
        taskDate: next.task_date,
        durationMinutes: next.duration_minutes,
      };
    }
  }

  return {
    score: Math.round(score * 100),
    masteryBefore: Math.round(previous * 100),
    masteryAfter: Math.round(updated * 100),
    topicTitle: topic?.title ?? null,
    nextUp,
  };
}
