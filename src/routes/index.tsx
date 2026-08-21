import { createFileRoute, redirect } from "@tanstack/react-router";

import { dashboardQuery } from "@/lib/studentos.queries";

export const Route = createFileRoute("/")({
  loader: async ({ context }) => {
    const data = await context.queryClient.ensureQueryData(dashboardQuery);
    throw redirect({ to: data ? "/dashboard" : "/onboarding" });
  },
  component: () => null,
});
