import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import {
  ArrowLeft,
  CalendarClock,
  CheckCircle2,
  Circle,
  Flag,
  Loader2,
  Pause,
  Play,
  Sparkles,
  Target,
  Timer,
} from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AIBadge, AppShell } from "@/components/studentos/AppShell";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { completeStudySessionFn, startStudySessionFn } from "@/lib/studentos.functions";
import { STAGE_LABEL, studyObjectivesQuery, studySessionQuery } from "@/lib/studentos.queries";
import { formatClock, useStudyTimer } from "@/lib/use-study-timer";

export const Route = createFileRoute("/study/$taskId")({
  loader: ({ context, params }) =>
    context.queryClient.ensureQueryData(studySessionQuery(params.taskId)),
  head: () => ({
    meta: [
      { title: "Study session — AI StudentOS" },
      {
        name: "description",
        content:
          "A focused, timed study session with clear objectives. Finish when you're ready, then test yourself with a short quiz.",
      },
      { property: "og:title", content: "Study session — AI StudentOS" },
      {
        property: "og:description",
        content: "Timed study session with objectives, pause/resume and a follow-up quiz.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  errorComponent: StudyError,
  notFoundComponent: StudyError,
  component: StudyPage,
});

function StudyError() {
  return (
    <AppShell>
      <div className="glass mx-auto max-w-md rounded-3xl p-8 text-center">
        <h1 className="text-xl font-semibold">Could not open this session</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          The task may have been replaced by a newer plan.
        </p>
        <Button asChild className="mt-6">
          <Link to="/dashboard">Back to dashboard</Link>
        </Button>
      </div>
    </AppShell>
  );
}

type Completion = Awaited<ReturnType<typeof completeStudySessionFn>>;

function StudyPage() {
  const { taskId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data } = useSuspenseQuery(studySessionQuery(taskId));
  const objectives = useQuery(studyObjectivesQuery(taskId));
  const startSession = useServerFn(startStudySessionFn);
  const completeSession = useServerFn(completeStudySessionFn);

  const timer = useStudyTimer(taskId, data.task.durationMinutes);
  const [checked, setChecked] = useState<Record<number, boolean>>({});
  const [completion, setCompletion] = useState<Completion | null>(null);

  const startMutation = useMutation({
    mutationFn: () => startSession({ data: { taskId } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
    onError: (error: Error) => toast.error(error.message),
  });

  const finishMutation = useMutation({
    mutationFn: (studiedSeconds: number) =>
      completeSession({ data: { taskId, studiedSeconds } }),
    onSuccess: async (result) => {
      timer.reset();
      setCompletion(result);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["dashboard"] }),
        queryClient.invalidateQueries({ queryKey: ["study-session", taskId] }),
      ]);
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const { task, topic, subject, goal } = data;
  const accent = subject?.color ?? "var(--primary)";

  const begin = () => {
    timer.start();
    startMutation.mutate();
  };

  const finish = () => {
    // Freeze the clock first so the recorded time matches what the student saw.
    timer.pause();
    finishMutation.mutate(timer.elapsedSeconds);
  };

  /* ---------------- Completion screen ---------------- */
  if (completion) {
    return (
      <AppShell>
        <div className="mx-auto max-w-xl">
          <div className="glass rounded-3xl p-8 text-center">
            <AIBadge>Session complete</AIBadge>
            <h1 className="font-display mt-4 text-4xl font-semibold">Session complete</h1>
            <p className="mt-2 text-muted-foreground">{completion.topicTitle}</p>

            <div className="mt-6 grid grid-cols-2 gap-3 text-left sm:grid-cols-4">
              <Stat label="Planned" value={`${completion.plannedMinutes} min`} />
              <Stat label="Studied" value={`${completion.studiedMinutes} min`} />
              <Stat
                label="Mastery"
                value={`${completion.masteryBefore}% → ${completion.masteryAfter}%`}
              />
              <Stat label="Status" value={STAGE_LABEL[completion.stage]} />
            </div>
            {completion.finishedEarly ? (
              <p className="mt-3 text-xs text-muted-foreground">
                Finished early — that's fine. The quiz will tell us whether it stuck.
              </p>
            ) : null}
          </div>

          <div className="glass mt-4 rounded-3xl p-8 text-center">
            <h2 className="text-xl font-semibold">Ready to test your understanding?</h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Five quick questions update your mastery and reshape the next sessions.
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {completion.topicId ? (
                <Button
                  size="lg"
                  onClick={() =>
                    navigate({
                      to: "/quiz/$topicId",
                      params: { topicId: completion.topicId as string },
                      search: { taskId: completion.taskId },
                    })
                  }
                >
                  Take 5-question quiz
                </Button>
              ) : null}
              <Button size="lg" variant="outline" asChild>
                <Link to="/dashboard">Back to dashboard</Link>
              </Button>
            </div>
          </div>
        </div>
      </AppShell>
    );
  }

  /* ---------------- Already studied (re-opened later) ---------------- */
  const alreadyStudied = task.stage === "studied" || task.stage === "complete";

  const objectiveList = objectives.data?.objectives ?? [];
  const checkedCount = objectiveList.filter((_, i) => checked[i]).length;

  return (
    <AppShell>
      <Link
        to="/dashboard"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" /> Dashboard
      </Link>

      <div className="mt-4 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="size-2.5 rounded-full" style={{ backgroundColor: accent }} />
            <span className="text-sm text-muted-foreground">{subject?.name ?? "General"}</span>
            {topic?.unit ? (
              <span className="text-xs text-muted-foreground">· {topic.unit}</span>
            ) : null}
          </div>
          <h1 className="font-display mt-2 text-3xl font-semibold sm:text-4xl">
            {task.topicTitle}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">{task.title}</p>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Badge variant="secondary" className="gap-1">
              <Timer className="size-3" /> {task.durationMinutes} min planned
            </Badge>
            <Badge variant="outline" className="capitalize">
              <Flag className="size-3" /> {task.priorityLabel} priority
            </Badge>
            {topic ? <Badge variant="outline">Mastery {topic.mastery}%</Badge> : null}
            <Badge variant={task.stage === "missed" ? "destructive" : "outline"}>
              {STAGE_LABEL[task.stage]}
            </Badge>
          </div>
        </div>
        {goal ? (
          <div className="text-right text-xs text-muted-foreground">
            <div className="flex items-center justify-end gap-1.5">
              <CalendarClock className="size-3" /> Scheduled {task.taskDate}
            </div>
            <div className="mt-1">
              {goal.daysRemaining} day{goal.daysRemaining === 1 ? "" : "s"} to {goal.title}
            </div>
          </div>
        ) : null}
      </div>

      <div className="mt-8 grid gap-4 lg:grid-cols-[1.1fr_1fr]">
        {/* Timer */}
        <section className="glass flex flex-col items-center rounded-3xl p-8 text-center">
          <TimerRing progress={timer.progress} color={accent}>
            <div className="font-display text-5xl font-semibold tabular-nums">
              {formatClock(timer.remainingSeconds)}
            </div>
            <div className="mt-1 text-[11px] tracking-wide text-muted-foreground uppercase">
              {timer.overtime ? "Planned time reached" : timer.running ? "Remaining" : timer.paused ? "Paused" : "Ready"}
            </div>
          </TimerRing>

          <p className="mt-4 text-sm text-muted-foreground">
            Studied {formatClock(timer.elapsedSeconds)} of {task.durationMinutes}:00
            {timer.overtime ? " — finish whenever you're ready." : ""}
          </p>

          {alreadyStudied && !timer.started ? (
            <div className="mt-6 space-y-3">
              <p className="text-sm text-muted-foreground">
                You've already studied this session
                {data.session.studiedMinutes ? ` (${data.session.studiedMinutes} min)` : ""}.
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {task.topicId ? (
                  <Button
                    onClick={() =>
                      navigate({
                        to: "/quiz/$topicId",
                        params: { topicId: task.topicId as string },
                        search: { taskId: task.id },
                      })
                    }
                  >
                    {task.stage === "studied" ? "Take 5-question quiz" : "Retake quiz"}
                  </Button>
                ) : null}
                <Button variant="outline" onClick={begin}>
                  <Play className="size-4" /> Study again
                </Button>
              </div>
            </div>
          ) : !timer.started ? (
            <Button size="lg" className="mt-6" onClick={begin} disabled={!timer.hydrated}>
              <Play className="size-4" /> Start session
            </Button>
          ) : (
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              {timer.running ? (
                <Button variant="secondary" size="lg" onClick={timer.pause}>
                  <Pause className="size-4" /> Pause
                </Button>
              ) : (
                <Button variant="secondary" size="lg" onClick={timer.resume}>
                  <Play className="size-4" /> Resume
                </Button>
              )}
              <Button size="lg" onClick={finish} disabled={finishMutation.isPending}>
                {finishMutation.isPending ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  <CheckCircle2 className="size-4" />
                )}
                Finish session
              </Button>
            </div>
          )}
        </section>

        {/* Objectives + focus */}
        <section className="space-y-4">
          <div className="glass rounded-3xl p-6">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Target className="size-4 text-primary" /> Session objectives
              </h2>
              {objectiveList.length > 0 ? (
                <span className="text-xs text-muted-foreground">
                  {checkedCount}/{objectiveList.length}
                </span>
              ) : null}
            </div>
            {objectives.isPending ? (
              <div className="mt-4 flex items-center gap-2 text-sm text-muted-foreground">
                <Loader2 className="size-4 animate-spin text-primary" /> Writing objectives…
              </div>
            ) : objectiveList.length === 0 ? (
              <p className="mt-4 text-sm text-muted-foreground">
                Focus on understanding the core idea and solving one practice problem.
              </p>
            ) : (
              <ul className="mt-4 space-y-2">
                {objectiveList.map((item, i) => {
                  const done = !!checked[i];
                  return (
                    <li key={item}>
                      <button
                        type="button"
                        onClick={() => setChecked((prev) => ({ ...prev, [i]: !prev[i] }))}
                        className={`flex w-full items-start gap-3 rounded-xl border px-3 py-2.5 text-left text-sm transition-colors ${
                          done ? "border-primary/50 bg-primary/10" : "border-border hover:bg-secondary"
                        }`}
                      >
                        {done ? (
                          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                        ) : (
                          <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground/50" />
                        )}
                        <span className={done ? "text-muted-foreground line-through" : ""}>{item}</span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {objectiveList.length > 0 ? (
              <Progress value={(checkedCount / objectiveList.length) * 100} className="mt-4" />
            ) : null}
          </div>

          {task.reason ? (
            <div className="glass rounded-3xl p-6">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Sparkles className="size-4 text-accent" /> Why this session now
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">{task.reason}</p>
            </div>
          ) : null}

          <div className="glass rounded-3xl p-6">
            <h2 className="text-sm font-semibold">Session progress</h2>
            <div className="mt-3 space-y-2 text-sm text-muted-foreground">
              <Row label="Time" value={`${Math.round(timer.progress * 100)}%`} />
              <Row
                label="Objectives"
                value={objectiveList.length ? `${checkedCount}/${objectiveList.length}` : "—"}
              />
              <Row label="Next step" value="Finish → 5-question quiz" />
            </div>
          </div>
        </section>
      </div>
    </AppShell>
  );
}

function TimerRing({
  progress,
  color,
  children,
}: {
  progress: number;
  color: string;
  children: React.ReactNode;
}) {
  const radius = 84;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - Math.min(1, Math.max(0, progress)));
  return (
    <div className="relative grid size-56 place-items-center">
      <svg className="size-56 -rotate-90" viewBox="0 0 200 200">
        <circle
          cx="100"
          cy="100"
          r={radius}
          fill="none"
          stroke="currentColor"
          strokeWidth="10"
          className="text-secondary"
        />
        <circle
          cx="100"
          cy="100"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          className="transition-[stroke-dashoffset] duration-1000 ease-linear"
        />
      </svg>
      <div className="absolute text-center">{children}</div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-border/60 bg-secondary/40 p-3">
      <div className="text-[11px] tracking-wide text-muted-foreground uppercase">{label}</div>
      <div className="mt-1 text-sm font-semibold">{value}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between">
      <span>{label}</span>
      <span className="text-foreground">{value}</span>
    </div>
  );
}
