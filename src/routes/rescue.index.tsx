import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { AlertTriangle, LifeBuoy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AIBadge, AppShell } from "@/components/studentos/AppShell";
import { StatTile, TaskCard } from "@/components/studentos/dashboard-parts";
import { Button } from "@/components/ui/button";
import { updateTaskStatusFn } from "@/lib/studentos.functions";
import { dashboardQuery } from "@/lib/studentos.queries";

export const Route = createFileRoute("/rescue/")({
  loader: ({ context }) => context.queryClient.ensureQueryData(dashboardQuery),
  head: () => ({
    meta: [
      { title: "Rescue Mode — AI StudentOS" },
      {
        name: "description",
        content:
          "Fell behind? Rescue Mode rebuilds your remaining study days around the highest-impact topics.",
      },
      { property: "og:title", content: "Rescue Mode — AI StudentOS" },
      {
        property: "og:description",
        content: "Rebuild your study plan around missed sessions and the time you have left.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: RescuePage,
});

function RescuePage() {
  const { data } = useSuspenseQuery(dashboardQuery);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const updateStatus = useServerFn(updateTaskStatusFn);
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

  if (!data) {
    return (
      <AppShell>
        <div className="glass mx-auto max-w-md rounded-3xl p-8 text-center">
          <h1 className="text-2xl font-semibold">No active goal</h1>
          <Button className="mt-6" onClick={() => navigate({ to: "/onboarding" })}>
            Start onboarding
          </Button>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <AIBadge>Rescue Mode</AIBadge>
      <h1 className="mt-3 text-4xl font-semibold">Rebuild the rest of your plan</h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        {data.stats.missed} missed session(s) and {data.goal.daysRemaining} days left. Rescue Mode
        drops low-impact work, compresses the rest and re-explains every session.
      </p>

      <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <StatTile label="Missed" value={String(data.stats.missed)} />
        <StatTile label="Pending" value={String(data.stats.pending)} />
        <StatTile label="Days left" value={String(data.goal.daysRemaining)} />
        <StatTile label="Readiness" value={`${data.readiness}%`} />
      </div>

      <div className="mt-6 flex flex-wrap gap-2">
        <Button
          onClick={() =>
            navigate({
              to: "/plan/generating",
              search: { goalId: data.goal.id, rescue: true },
            })
          }
        >
          <LifeBuoy className="size-4" /> Run Rescue re-plan
        </Button>
        <Button variant="ghost" onClick={() => navigate({ to: "/dashboard" })}>
          Back to dashboard
        </Button>
      </div>

      <h2 className="mt-10 flex items-center gap-2 text-lg font-semibold">
        <AlertTriangle className="size-4 text-destructive" /> Overdue sessions
      </h2>
      <div className="mt-4 space-y-3">
        {data.overdue.length === 0 ? (
          <div className="glass rounded-2xl p-8 text-center text-sm text-muted-foreground">
            Nothing overdue right now.
          </div>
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
      </div>
    </AppShell>
  );
}
