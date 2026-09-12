import { queryOptions } from "@tanstack/react-query";

import {
  getDashboardFn,
  getPlanDiffFn,
  getStudyObjectivesFn,
  getStudySessionFn,
} from "./studentos.functions";

export const dashboardQuery = queryOptions({
  queryKey: ["dashboard"],
  queryFn: () => getDashboardFn(),
  staleTime: 0,
});

export type Dashboard = Awaited<ReturnType<typeof getDashboardFn>>;
export type DashboardTask = NonNullable<Dashboard>["todayTasks"][number];
export type TaskStage = DashboardTask["stage"];

export const planDiffQuery = (planId: string) =>
  queryOptions({
    queryKey: ["plan-diff", planId],
    queryFn: () => getPlanDiffFn({ data: { planId } }),
    staleTime: 60_000,
  });

export type PlanDiffData = Awaited<ReturnType<typeof getPlanDiffFn>>;

export const studySessionQuery = (taskId: string) =>
  queryOptions({
    queryKey: ["study-session", taskId],
    queryFn: () => getStudySessionFn({ data: { taskId } }),
    staleTime: 0,
  });

export type StudySession = Awaited<ReturnType<typeof getStudySessionFn>>;

export const studyObjectivesQuery = (taskId: string) =>
  queryOptions({
    queryKey: ["study-objectives", taskId],
    queryFn: () => getStudyObjectivesFn({ data: { taskId } }),
    staleTime: Infinity,
  });

/** Human labels for the derived task stage. */
export const STAGE_LABEL: Record<TaskStage, string> = {
  pending: "Pending",
  in_progress: "In progress",
  studied: "Studied · Quiz pending",
  complete: "Complete",
  missed: "Missed",
};
