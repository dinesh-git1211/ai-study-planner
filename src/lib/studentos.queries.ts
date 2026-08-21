import { queryOptions } from "@tanstack/react-query";

import { getDashboardFn } from "./studentos.functions";

export const dashboardQuery = queryOptions({
  queryKey: ["dashboard"],
  queryFn: () => getDashboardFn(),
  staleTime: 0,
});

export type Dashboard = Awaited<ReturnType<typeof getDashboardFn>>;
export type DashboardTask = NonNullable<Dashboard>["todayTasks"][number];
