import { createServerFn } from "@tanstack/react-start";

import {
  completeStudySession,
  createGoal,
  generatePlan,
  generateQuiz,
  getDashboard,
  getPlanDiff,
  getStudyObjectives,
  getStudySession,
  simulateFallBehind,
  startStudySession,
  submitQuiz,
  updateTaskStatus,
} from "./studentos.server";

export const getDashboardFn = createServerFn({ method: "GET" }).handler(async () => {
  return await getDashboard();
});

export const createGoalFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: {
      title: string;
      targetDate: string;
      dailyMinutes: number;
      subjects: Array<{ name: string; raw: string }>;
    }) => data,
  )
  .handler(async ({ data }) => {
    return await createGoal(data);
  });

export const generatePlanFn = createServerFn({ method: "POST" })
  .inputValidator((data: { goalId?: string; rescue?: boolean }) => data)
  .handler(async ({ data }) => {
    return await generatePlan({ ...data, rescue: data.rescue === true });
  });

export const updateTaskStatusFn = createServerFn({ method: "POST" })
  .inputValidator((data: { taskId: string; status: "done" | "missed" | "pending" }) => data)
  .handler(async ({ data }) => {
    return await updateTaskStatus(data.taskId, data.status);
  });

export const simulateFallBehindFn = createServerFn({ method: "POST" }).handler(async () => {
  return await simulateFallBehind();
});

export const generateQuizFn = createServerFn({ method: "POST" })
  .inputValidator((data: { topicId: string }) => data)
  .handler(async ({ data }) => {
    return await generateQuiz(data.topicId);
  });

export const submitQuizFn = createServerFn({ method: "POST" })
  .inputValidator(
    (data: { topicId: string; correct: number; total: number; taskId?: string }) => data,
  )
  .handler(async ({ data }) => {
    return await submitQuiz(data);
  });

export const getPlanDiffFn = createServerFn({ method: "GET" })
  .inputValidator((data: { planId: string }) => data)
  .handler(async ({ data }) => {
    return await getPlanDiff(data.planId);
  });

/* Study sessions */

export const getStudySessionFn = createServerFn({ method: "GET" })
  .inputValidator((data: { taskId: string }) => data)
  .handler(async ({ data }) => {
    return await getStudySession(data.taskId);
  });

export const getStudyObjectivesFn = createServerFn({ method: "GET" })
  .inputValidator((data: { taskId: string }) => data)
  .handler(async ({ data }) => {
    return await getStudyObjectives(data.taskId);
  });

export const startStudySessionFn = createServerFn({ method: "POST" })
  .inputValidator((data: { taskId: string }) => data)
  .handler(async ({ data }) => {
    return await startStudySession(data.taskId);
  });

export const completeStudySessionFn = createServerFn({ method: "POST" })
  .inputValidator((data: { taskId: string; studiedSeconds: number }) => data)
  .handler(async ({ data }) => {
    return await completeStudySession(data);
  });
