import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useQueryClient } from "@tanstack/react-query";
import { Check, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { AIBadge } from "@/components/studentos/AppShell";
import { generatePlanFn } from "@/lib/studentos.functions";

export const Route = createFileRoute("/plan/generating")({
  validateSearch: (search: Record<string, unknown>) => ({
    goalId: typeof search["goalId"] === "string" ? search["goalId"] : undefined,
    rescue: search["rescue"] === true || search["rescue"] === "true",
  }),
  head: () => ({
    meta: [
      { title: "Building your plan — AI StudentOS" },
      {
        name: "description",
        content: "Scoring topics by deadline pressure, exam weight, weakness and backlog age.",
      },
      { property: "og:title", content: "Building your plan — AI StudentOS" },
      { property: "og:description", content: "Deterministic scheduling with AI explanations." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Generating,
});

const STEPS = [
  "Reading subjects and topics",
  "Scoring deadline pressure, weight, weakness, backlog",
  "Packing sessions into your daily capacity",
  "Writing a reason for every session",
  "Saving the plan",
];

function Generating() {
  const { goalId, rescue } = Route.useSearch();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const generate = useServerFn(generatePlanFn);
  const [step, setStep] = useState(0);
  const started = useRef(false);

  useEffect(() => {
    const timer = setInterval(() => setStep((s) => Math.min(STEPS.length - 1, s + 1)), 1400);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    generate({ data: { ...(goalId ? { goalId } : {}), rescue } })
      .then(async (result) => {
        await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
        if (rescue && result?.planId) {
          navigate({ to: "/rescue/result", search: { planId: result.planId } });
        } else {
          navigate({ to: "/dashboard" });
        }
      })
      .catch((error: Error) => {
        toast.error(error.message || "Plan generation failed");
        navigate({ to: "/onboarding" });
      });
  }, [generate, goalId, rescue, navigate, queryClient]);

  return (
    <div className="mx-auto flex min-h-screen max-w-2xl flex-col justify-center px-4 py-16">
      <AIBadge>{rescue ? "Rescue re-plan" : "Plan generation"}</AIBadge>
      <h1 className="mt-4 text-4xl font-semibold">Thinking through your schedule</h1>
      <p className="mt-2 text-muted-foreground">
        Ordering is computed by a deterministic priority engine. AI only writes the explanations.
      </p>
      <ol className="glass mt-8 space-y-4 rounded-3xl p-6">
        {STEPS.map((label, i) => (
          <li key={label} className="flex items-center gap-3">
            <span
              className={`grid size-6 shrink-0 place-items-center rounded-full border ${
                i < step
                  ? "border-primary bg-primary text-primary-foreground"
                  : i === step
                    ? "border-primary text-primary"
                    : "border-border text-muted-foreground"
              }`}
            >
              {i < step ? (
                <Check className="size-3.5" />
              ) : i === step ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <span className="text-[10px]">{i + 1}</span>
              )}
            </span>
            <span className={i <= step ? "text-foreground" : "text-muted-foreground"}>{label}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
