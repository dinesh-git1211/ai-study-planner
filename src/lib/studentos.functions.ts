import { createServerFn } from "@tanstack/react-start";

import {
  createGoal,
  generatePlan,
  generateQuiz,
  getDashboard,
  getPlanDiff,
  simulateFallBehind,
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
  .inputValidator((data: { topicId: string; correct: number; total: number }) => data)
  .handler(async ({ data }) => {
    return await submitQuiz(data);
  });

export const getPlanDiffFn = createServerFn({ method: "GET" })
  .inputValidator((data: { planId: string }) => data)
  .handler(async ({ data }) => {
    return await getPlanDiff(data.planId);
  });
