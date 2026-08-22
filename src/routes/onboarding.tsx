import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation } from "@tanstack/react-query";
import { ArrowLeft, ArrowRight, Loader2, Plus, Sparkles, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AIBadge } from "@/components/studentos/AppShell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Slider } from "@/components/ui/slider";
import { Textarea } from "@/components/ui/textarea";
import { createGoalFn } from "@/lib/studentos.functions";

export const Route = createFileRoute("/onboarding")({
  head: () => ({
    meta: [
      { title: "Set your goal — AI StudentOS" },
      {
        name: "description",
        content:
          "Tell AI StudentOS your exam, deadline and daily study time, paste your syllabus, and get an adaptive study plan.",
      },
      { property: "og:title", content: "Set your goal — AI StudentOS" },
      {
        property: "og:description",
        content: "Turn a syllabus and a deadline into a day-by-day, priority-ranked study plan.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Onboarding,
});

function defaultDate() {
  const d = new Date();
  d.setDate(d.getDate() + 21);
  return d.toISOString().slice(0, 10);
}

function Onboarding() {
  const navigate = useNavigate();
  const create = useServerFn(createGoalFn);
  const [step, setStep] = useState(0);
  const [title, setTitle] = useState("");
  const [targetDate, setTargetDate] = useState(defaultDate());
  const [dailyMinutes, setDailyMinutes] = useState(120);
  const [subjects, setSubjects] = useState([{ name: "", raw: "" }]);

  const mutation = useMutation({
    mutationFn: () =>
      create({
        data: {
          title: title.trim(),
          targetDate,
          dailyMinutes,
          subjects: subjects
            .filter((s) => s.name.trim() && s.raw.trim())
            .map((s) => ({ name: s.name.trim(), raw: s.raw.trim() })),
        },
      }),
    onSuccess: (result) => {
      navigate({ to: "/plan/generating", search: { goalId: result.goalId, rescue: false } });
    },
    onError: (error: Error) => toast.error(error.message || "Could not create the goal"),
  });

  const canNext =
    step === 0
      ? title.trim().length > 1 && targetDate > new Date().toISOString().slice(0, 10)
      : subjects.some((s) => s.name.trim() && s.raw.trim());

  return (
    <div className="mx-auto min-h-screen max-w-3xl px-4 py-14">
      <AIBadge>Step {step + 1} of 2</AIBadge>
      <h1 className="mt-4 text-4xl font-semibold">
        {step === 0 ? "What are you preparing for?" : "Paste your syllabus"}
      </h1>
      <p className="mt-2 max-w-xl text-muted-foreground">
        {step === 0
          ? "The deadline and your daily capacity drive the whole schedule. Be honest about the time you actually have."
          : "Dump raw syllabus text per subject — AI splits it into atomic, studyable topics. Ordering stays deterministic."}
      </p>

      <div className="glass mt-8 rounded-3xl p-6">
        {step === 0 ? (
          <div className="space-y-6">
            <div className="space-y-2">
              <Label htmlFor="title">Goal</Label>
              <Input
                id="title"
                placeholder="End-semester exams — Computer Science"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="date">Target date</Label>
              <Input
                id="date"
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
              />
            </div>
            <div className="space-y-3">
              <Label>
                Daily study time · <span className="text-primary">{dailyMinutes} min</span>
              </Label>
              <Slider
                value={[dailyMinutes]}
                min={30}
                max={480}
                step={15}
                onValueChange={(v) => setDailyMinutes(v[0] ?? 120)}
              />
            </div>
          </div>
        ) : (
          <div className="space-y-5">
            {subjects.map((subject, i) => (
              <div key={i} className="rounded-2xl border border-border/70 p-4">
                <div className="flex items-center gap-2">
                  <Input
                    placeholder={`Subject ${i + 1} name`}
                    value={subject.name}
                    onChange={(e) =>
                      setSubjects((prev) =>
                        prev.map((s, j) => (j === i ? { ...s, name: e.target.value } : s)),
                      )
                    }
                  />
                  {subjects.length > 1 && (
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setSubjects((prev) => prev.filter((_, j) => j !== i))}
                    >
                      <Trash2 className="size-4" />
                    </Button>
                  )}
                </div>
                <Textarea
                  className="mt-3 min-h-32"
                  placeholder={"Unit 1: Trees, Graphs, Shortest paths\nUnit 2: Dynamic programming..."}
                  value={subject.raw}
                  onChange={(e) =>
                    setSubjects((prev) =>
                      prev.map((s, j) => (j === i ? { ...s, raw: e.target.value } : s)),
                    )
                  }
                />
              </div>
            ))}
            <Button
              variant="outline"
              onClick={() => setSubjects((prev) => [...prev, { name: "", raw: "" }])}
            >
              <Plus className="size-4" /> Add subject
            </Button>
          </div>
        )}
      </div>

      <div className="mt-6 flex items-center justify-between">
        <Button variant="ghost" disabled={step === 0} onClick={() => setStep(0)}>
          <ArrowLeft className="size-4" /> Back
        </Button>
        {step === 0 ? (
          <Button disabled={!canNext} onClick={() => setStep(1)}>
            Continue <ArrowRight className="size-4" />
          </Button>
        ) : (
          <Button disabled={!canNext || mutation.isPending} onClick={() => mutation.mutate()}>
            {mutation.isPending ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Sparkles className="size-4" />
            )}
            Parse syllabus & build plan
          </Button>
        )}
      </div>
    </div>
  );
}
