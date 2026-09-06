import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { ArrowLeft, LifeBuoy } from "lucide-react";

import { AIBadge, AppShell } from "@/components/studentos/AppShell";
import { PlanDiff } from "@/components/studentos/PlanDiff";
import { Button } from "@/components/ui/button";
import { planDiffQuery } from "@/lib/studentos.queries";

export const Route = createFileRoute("/rescue/result")({
  validateSearch: (search: Record<string, unknown>) => ({
    planId: typeof search["planId"] === "string" ? search["planId"] : "",
  }),
  loaderDeps: ({ search }) => ({ planId: search.planId }),
  loader: ({ context, deps }) =>
    deps.planId ? context.queryClient.ensureQueryData(planDiffQuery(deps.planId)) : null,
  head: () => ({
    meta: [
      { title: "Rescue result — AI StudentOS" },
      {
        name: "description",
        content:
          "See exactly what your rescue re-plan changed: sessions added, moved and dropped, with the reasoning behind each change.",
      },
      { property: "og:title", content: "Rescue result — AI StudentOS" },
      {
        property: "og:description",
        content: "Before and after comparison of your rebuilt study plan.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: RescueResult,
});

function RescueResult() {
  const { planId } = Route.useSearch();
  const navigate = useNavigate();
  const { data } = useSuspenseQuery(planDiffQuery(planId));

  if (!planId || !data) {
    return (
      <AppShell>
        <div className="glass mx-auto max-w-md rounded-3xl p-8 text-center">
          <h1 className="text-2xl font-semibold">Plan not found</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            This plan version no longer exists.
          </p>
          <Button className="mt-6" onClick={() => navigate({ to: "/dashboard" })}>
            Back to dashboard
          </Button>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <AIBadge>{data.kind === "rescue" ? "Rescue result" : "Plan result"}</AIBadge>
      <h1 className="mt-3 text-4xl font-semibold">
        Plan v{data.version} — before vs after
      </h1>
      <p className="mt-2 max-w-2xl text-muted-foreground">
        Generated {new Date(data.generatedAt).toLocaleString()} · {data.sessionCount} sessions across{" "}
        {data.daysRemaining} remaining day{data.daysRemaining === 1 ? "" : "s"}.
      </p>

      <div className="mt-6">
        <PlanDiff plan={data} />
      </div>

      <div className="mt-8 flex flex-wrap gap-2">
        <Button asChild>
          <Link to="/dashboard">Go to today's sessions</Link>
        </Button>
        <Button asChild variant="ghost">
          <Link to="/rescue">
            <ArrowLeft className="size-4" /> Back to Rescue Mode
          </Link>
        </Button>
        <Button asChild variant="outline">
          <Link to="/rescue">
            <LifeBuoy className="size-4" /> Run another rescue
          </Link>
        </Button>
      </div>
    </AppShell>
  );
}
