import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, LifeBuoy, RefreshCw, Zap } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AIBadge, AppShell } from "@/components/studentos/AppShell";
import { ReadinessRing, StatTile, TaskCard } from "@/components/studentos/dashboard-parts";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { simulateFallBehindFn, updateTaskStatusFn } from "@/lib/studentos.functions";
import { dashboardQuery } from "@/lib/studentos.queries";

export const Route = createFileRoute("/dashboard")({
  loader: ({ context }) => context.queryClient.ensureQueryData(dashboardQuery),
  head: () => ({
    meta: [
      { title: "Study dashboard — AI StudentOS" },
      {
        name: "description",
        content:
          "Today's study sessions, exam readiness, countdown and mastery per topic in one adaptive dashboard.",
      },
      { property: "og:title", content: "Study dashboard — AI StudentOS" },
      {
        property: "og:description",
        content: "Track readiness, complete sessions and trigger Rescue Mode when you fall behind.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Dashboard,
});

function Dashboard() {
  const { data } = useSuspenseQuery(dashboardQuery);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const updateStatus = useServerFn(updateTaskStatusFn);
  const fallBehind = useServerFn(simulateFallBehindFn);
  const [busyId, setBusyId] = useState<string | null>(null);

  const statusMutation = useMutation({
    mutationFn: (vars: { taskId: string; status: "done" | "missed" }) =>
      updateStatus({ data: vars }),
    onMutate: (vars) => setBusyId(vars.taskId),
    onSettled: async () => {
      setBusyId(null);
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const demoMutation = useMutation({
    mutationFn: () => fallBehind(),
    onSuccess: async (result) => {
      toast.success(`${result.missed} session(s) marked missed — Rescue Mode is now available.`);
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (!data) {
    return (
      <AppShell>
        <div className="glass mx-auto max-w-md rounded-3xl p-8 text-center">
          <h1 className="text-2xl font-semibold">No active goal yet</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Create a goal and paste your syllabus to generate your first plan.
          </p>
          <Button className="mt-6" onClick={() => navigate({ to: "/onboarding" })}>
            Start onboarding
          </Button>
        </div>
      </AppShell>
    );
  }

  const latestPlan = data.plans[0];

  return (
    <AppShell>
      <div className="flex flex-wrap items-start justify-between gap-6">
        <div>
          <AIBadge>{data.goal.daysRemaining} days left</AIBadge>
          <h1 className="mt-3 text-4xl font-semibold">{data.goal.title}</h1>
          <p className="mt-2 text-muted-foreground">
            Target {data.goal.targetDate} · {data.goal.dailyMinutes} min/day ·{" "}
            {data.stats.minutesToday} min queued today
          </p>
          {latestPlan ? (
            <p className="mt-3 max-w-xl text-sm text-muted-foreground">
              Plan v{latestPlan.version}: {data.stats.total} session
              {data.stats.total === 1 ? "" : "s"} across {data.goal.daysRemaining} day
              {data.goal.daysRemaining === 1 ? "" : "s"}
              {latestPlan.summary
                ? ` — ${latestPlan.summary.replace(/^\d+\s+sessions?\s+across\s+\d+\s+days?,?\s*/i, "")}`
                : ""}
            </p>
          ) : null}
        </div>
        <ReadinessRing value={data.readiness} />
      </div>

      {data.needsRescue ? (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-destructive/40 bg-destructive/10 p-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 size-5 text-destructive" />
            <div>
              <div className="font-medium">You're behind schedule</div>
              <div className="text-sm text-muted-foreground">
                {data.stats.missed} missed session(s). Rescue Mode rebuilds the remaining days
                around what's left.
              </div>
            </div>
          </div>
          <Button asChild variant="destructive">
            <Link to="/rescue">
              <LifeBuoy className="size-4" /> Open Rescue Mode
            </Link>
          </Button>
        </div>
      ) : null}

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Sessions done" value={`${data.stats.done}/${data.stats.total}`} />
        <StatTile label="Missed" value={String(data.stats.missed)} />
        <StatTile label="Pending" value={String(data.stats.pending)} />
        <StatTile label="Progress" value={`${data.stats.progress}%`} />
      </div>
      <Progress value={data.stats.progress} className="mt-3" />

      <div className="mt-8 flex flex-wrap gap-2">
        <Button
          variant="outline"
          onClick={() => navigate({ to: "/plan/generating", search: { goalId: data.goal.id, rescue: false } })}
        >
          <RefreshCw className="size-4" /> Regenerate plan
        </Button>
        <Button variant="ghost" disabled={demoMutation.isPending} onClick={() => demoMutation.mutate()}>
          <Zap className="size-4" /> Simulate falling behind
        </Button>
      </div>

      <Tabs defaultValue="today" className="mt-6">
        <TabsList>
          <TabsTrigger value="today">Today</TabsTrigger>
          <TabsTrigger value="overdue">Overdue ({data.overdue.length})</TabsTrigger>
          <TabsTrigger value="upcoming">Upcoming</TabsTrigger>
          <TabsTrigger value="mastery">Mastery</TabsTrigger>
          <TabsTrigger value="activity">Activity</TabsTrigger>
        </TabsList>

        <TabsContent value="today" className="mt-4 space-y-3">
          {data.todayTasks.length === 0 ? (
            <Empty text="Nothing scheduled for today." />
          ) : (
            data.todayTasks.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                busy={busyId === task.id}
                onStatus={(status) => statusMutation.mutate({ taskId: task.id, status })}
              />
            ))
          )}
        </TabsContent>

        <TabsContent value="overdue" className="mt-4 space-y-3">
          {data.overdue.length === 0 ? (
            <Empty text="No overdue sessions. You're on track." />
          ) : (
            data.overdue.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                busy={busyId === task.id}
                onStatus={(status) => statusMutation.mutate({ taskId: task.id, status })}
              />
            ))
          )}
        </TabsContent>

        <TabsContent value="upcoming" className="mt-4 space-y-3">
          {data.upcoming.length === 0 ? (
            <Empty text="No upcoming sessions scheduled." />
          ) : (
            data.upcoming.map((task) => (
              <TaskCard
                key={task.id}
                task={task}
                busy={busyId === task.id}
                onStatus={(status) => statusMutation.mutate({ taskId: task.id, status })}
              />
            ))
          )}
        </TabsContent>

        <TabsContent value="mastery" className="mt-4 grid gap-4 md:grid-cols-2">
          {data.subjects.map((subject) => (
            <div key={subject.id} className="glass rounded-2xl p-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <span
                    className="size-2.5 rounded-full"
                    style={{ backgroundColor: subject.color ?? "var(--primary)" }}
                  />
                  <span className="font-medium">{subject.name}</span>
                </div>
                <span className="text-xs text-muted-foreground">
                  {subject.weightShare}% weight · {subject.mastery}% mastery
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {subject.topics.map((topic) => (
                  <Link
                    key={topic.id}
                    to="/quiz/$topicId"
                    params={{ topicId: topic.id }}
                    className="flex items-center gap-3 rounded-lg px-2 py-1.5 text-sm hover:bg-secondary"
                  >
                    <span className="min-w-0 flex-1 truncate">{topic.title}</span>
                    <span className="h-1.5 w-24 overflow-hidden rounded-full bg-secondary">
                      <span
                        className="block h-full rounded-full bg-primary"
                        style={{ width: `${topic.mastery}%` }}
                      />
                    </span>
                    <span className="w-9 text-right text-xs text-muted-foreground">
                      {topic.mastery}%
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </TabsContent>

        <TabsContent value="activity" className="mt-4 space-y-4">
          <div className="glass rounded-2xl p-4">
            <h3 className="text-sm font-semibold">Plan history</h3>
            <ul className="mt-3 space-y-2 text-sm">
              {data.plans.map((plan) => (
                <li key={plan.id}>
                  <Link
                    to="/rescue/result"
                    search={{ planId: plan.id }}
                    className="flex items-start justify-between gap-4 rounded-lg px-2 py-1.5 hover:bg-secondary"
                  >
                    <span className="text-muted-foreground">
                      v{plan.version} · {plan.summary}
                    </span>
                    <span className="shrink-0 text-xs text-primary">{plan.confidence ?? 0}%</span>
                  </Link>
                </li>
              ))}
            </ul>
          </div>
          <div className="glass rounded-2xl p-4">
            <h3 className="text-sm font-semibold">Timeline</h3>
            <ul className="mt-3 space-y-2 text-sm text-muted-foreground">
              {data.events.map((event) => (
                <li key={event.id} className="flex items-center justify-between gap-4">
                  <span className="capitalize">{event.type.replace(/_/g, " ")}</span>
                  <span className="text-xs">{new Date(event.createdAt).toLocaleString()}</span>
                </li>
              ))}
            </ul>
          </div>
        </TabsContent>
      </Tabs>
    </AppShell>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="glass rounded-2xl p-8 text-center text-sm text-muted-foreground">{text}</div>
  );
}
