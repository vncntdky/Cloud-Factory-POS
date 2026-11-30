-- Per-batch plan: batch_plan() (M2)
-- Owner: package P1 (see the build design). Stub written by the lead; replaced by the package.
-- TEMPORARY (package P2, for its own tests only): M3's D1 reads batch_plan_at(p_at).order.cost_cents. Package P1's
-- real batch_plan_at replaces this whole file at merge.
create function public.batch_plan_at(p_at timestamptz) returns jsonb language sql stable as $$ select '{"order":{"cost_cents":0,"pieces":0}}'::jsonb $$;
revoke all on function public.batch_plan_at(timestamptz) from public, anon, authenticated;
