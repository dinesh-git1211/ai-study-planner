-- Fixed demo user for the competition build (no auth yet)
CREATE OR REPLACE FUNCTION public.demo_user_id()
RETURNS uuid
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$ SELECT '11111111-1111-4111-8111-111111111111'::uuid $$;

INSERT INTO public.profiles (id, name, college, email)
VALUES (public.demo_user_id(), 'Demo Student', 'Demo College', 'demo@studentos.app')
ON CONFLICT (id) DO NOTHING;

-- Schema additions (additive only)
ALTER TABLE public.tasks ADD COLUMN IF NOT EXISTS plan_id uuid REFERENCES public.plans(id) ON DELETE SET NULL;
ALTER TABLE public.goals ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active';
CREATE INDEX IF NOT EXISTS tasks_user_date_status_idx ON public.tasks (user_id, task_date, status);
CREATE INDEX IF NOT EXISTS tasks_plan_id_idx ON public.tasks (plan_id);

-- Grants
GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles, public.goals, public.subjects, public.topics, public.tasks, public.quiz_attempts, public.plans, public.plan_events TO anon, authenticated;
GRANT ALL ON public.profiles, public.goals, public.subjects, public.topics, public.tasks, public.quiz_attempts, public.plans, public.plan_events TO service_role;
GRANT EXECUTE ON FUNCTION public.demo_user_id() TO anon, authenticated, service_role;

-- Narrowly scoped policies: only the demo user's rows are reachable
CREATE POLICY "demo profile" ON public.profiles FOR ALL TO anon, authenticated
  USING (id = public.demo_user_id()) WITH CHECK (id = public.demo_user_id());

CREATE POLICY "demo goals" ON public.goals FOR ALL TO anon, authenticated
  USING (user_id = public.demo_user_id()) WITH CHECK (user_id = public.demo_user_id());

CREATE POLICY "demo tasks" ON public.tasks FOR ALL TO anon, authenticated
  USING (user_id = public.demo_user_id()) WITH CHECK (user_id = public.demo_user_id());

CREATE POLICY "demo plans" ON public.plans FOR ALL TO anon, authenticated
  USING (user_id = public.demo_user_id()) WITH CHECK (user_id = public.demo_user_id());

CREATE POLICY "demo plan events" ON public.plan_events FOR ALL TO anon, authenticated
  USING (user_id = public.demo_user_id()) WITH CHECK (user_id = public.demo_user_id());

CREATE POLICY "demo quiz attempts" ON public.quiz_attempts FOR ALL TO anon, authenticated
  USING (user_id = public.demo_user_id()) WITH CHECK (user_id = public.demo_user_id());

CREATE POLICY "demo subjects" ON public.subjects FOR ALL TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.goals g WHERE g.id = subjects.goal_id AND g.user_id = public.demo_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.goals g WHERE g.id = subjects.goal_id AND g.user_id = public.demo_user_id()));

CREATE POLICY "demo topics" ON public.topics FOR ALL TO anon, authenticated
  USING (EXISTS (SELECT 1 FROM public.subjects s JOIN public.goals g ON g.id = s.goal_id WHERE s.id = topics.subject_id AND g.user_id = public.demo_user_id()))
  WITH CHECK (EXISTS (SELECT 1 FROM public.subjects s JOIN public.goals g ON g.id = s.goal_id WHERE s.id = topics.subject_id AND g.user_id = public.demo_user_id()));