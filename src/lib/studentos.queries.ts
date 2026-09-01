import { queryOptions } from "@tanstack/react-query";

import { getDashboardFn, getPlanDiffFn } from "./studentos.functions";

export const dashboardQuery = queryOptions({
  queryKey: ["dashboard"],
  queryFn: () => getDashboardFn(),
  staleTime: 0,
});

export type Dashboard = Awaited<ReturnType<typeof getDashboardFn>>;
export type DashboardTask = NonNullable<Dashboard>["todayTasks"][number];

export const planDiffQuery = (planId: string) =>
  queryOptions({
    queryKey: ["plan-diff", planId],
    queryFn: () => getPlanDiffFn({ data: { planId } }),
    staleTime: 60_000,
  });

export type PlanDiffData = Awaited<ReturnType<typeof getPlanDiffFn>>;
