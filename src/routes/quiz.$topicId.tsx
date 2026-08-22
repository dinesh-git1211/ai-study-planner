import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { AIBadge, AppShell } from "@/components/studentos/AppShell";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { generateQuizFn, submitQuizFn } from "@/lib/studentos.functions";

export const Route = createFileRoute("/quiz/$topicId")({
  head: () => ({
    meta: [
      { title: "Topic quiz — AI StudentOS" },
      {
        name: "description",
        content:
          "Take a 5-question diagnostic quiz to update your mastery score and re-prioritise your study plan.",
      },
      { property: "og:title", content: "Topic quiz — AI StudentOS" },
      {
        property: "og:description",
        content: "Five adaptive questions that update your mastery and future sessions.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: QuizPage,
});

function QuizPage() {
  const { topicId } = Route.useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const generate = useServerFn(generateQuizFn);
  const submit = useServerFn(submitQuizFn);

  const [index, setIndex] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [correct, setCorrect] = useState(0);
  const [result, setResult] = useState<{
    score: number;
    masteryBefore: number;
    masteryAfter: number;
  } | null>(null);

  const quiz = useQuery({
    queryKey: ["quiz", topicId],
    queryFn: () => generate({ data: { topicId } }),
    staleTime: Infinity,
  });

  const submitMutation = useMutation({
    mutationFn: (vars: { correct: number; total: number }) =>
      submit({ data: { topicId, ...vars } }),
    onSuccess: async (data) => {
      setResult({
        score: data.score,
        masteryBefore: data.masteryBefore,
        masteryAfter: data.masteryAfter,
      });
      await queryClient.invalidateQueries({ queryKey: ["dashboard"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });

  if (quiz.isPending) {
    return (
      <AppShell>
        <div className="glass mx-auto flex max-w-md items-center gap-3 rounded-3xl p-8">
          <Loader2 className="size-4 animate-spin text-primary" />
          <span className="text-sm text-muted-foreground">Writing your questions…</span>
        </div>
      </AppShell>
    );
  }

  if (quiz.isError || !quiz.data) {
    return (
      <AppShell>
        <div className="glass mx-auto max-w-md rounded-3xl p-8 text-center">
          <h1 className="text-xl font-semibold">Could not load this quiz</h1>
          <Button className="mt-6" onClick={() => navigate({ to: "/dashboard" })}>
            Back to dashboard
          </Button>
        </div>
      </AppShell>
    );
  }

  const { topic, questions } = quiz.data;

  if (result) {
    return (
      <AppShell>
        <div className="glass mx-auto max-w-md rounded-3xl p-8 text-center">
          <AIBadge>Mastery updated</AIBadge>
          <h1 className="mt-4 font-display text-4xl font-semibold">{result.score}%</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {topic.title}: mastery {result.masteryBefore}% → {result.masteryAfter}%
          </p>
          <Button className="mt-6" onClick={() => navigate({ to: "/dashboard" })}>
            Back to dashboard
          </Button>
        </div>
      </AppShell>
    );
  }

  const question = questions[index];
  if (!question) return null;
  const isLast = index === questions.length - 1;

  const next = () => {
    if (picked === null) return;
    const nowCorrect = correct + (picked === question.answerIndex ? 1 : 0);
    setCorrect(nowCorrect);
    setPicked(null);
    if (isLast) {
      submitMutation.mutate({ correct: nowCorrect, total: questions.length });
    } else {
      setIndex(index + 1);
    }
  };

  return (
    <AppShell>
      <div className="mx-auto max-w-2xl">
        <AIBadge>{topic.subjectName}</AIBadge>
        <h1 className="mt-3 text-3xl font-semibold">{topic.title}</h1>
        <Progress value={((index + 1) / questions.length) * 100} className="mt-4" />
        <p className="mt-2 text-xs text-muted-foreground">
          Question {index + 1} of {questions.length}
        </p>

        <div className="glass mt-6 rounded-3xl p-6">
          <h2 className="text-lg font-medium">{question.question}</h2>
          <div className="mt-4 space-y-2">
            {question.options.map((option, i) => {
              const selected = picked === i;
              return (
                <button
                  key={option}
                  type="button"
                  onClick={() => setPicked(i)}
                  className={`flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm transition-colors ${
                    selected
                      ? "border-primary bg-primary/10"
                      : "border-border hover:bg-secondary"
                  }`}
                >
                  {selected ? (
                    <CheckCircle2 className="size-4 text-primary" />
                  ) : (
                    <XCircle className="size-4 text-muted-foreground/40" />
                  )}
                  {option}
                </button>
              );
            })}
          </div>
          <Button
            className="mt-6 w-full"
            disabled={picked === null || submitMutation.isPending}
            onClick={next}
          >
            {isLast ? "Finish quiz" : "Next question"}
          </Button>
        </div>
      </div>
    </AppShell>
  );
}
