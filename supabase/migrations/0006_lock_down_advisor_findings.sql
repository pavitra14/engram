-- Closes what Supabase's security advisor listed. Applied to the project on 14 Dec 2026
-- as "0006_lock_down_advisor_findings"; this file is the same SQL, added to the repo later.
--  * rls_auto_enable() is a helper of the project's own and no client should call it.
--  * Three tables are written only by server functions. Row level security was on with no
--    policy, which already refused everyone; a policy that says so makes it plain.
--  * The app only reads feature_flags, so its write grants go.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;

create policy sync_receipts_no_client_access on public.sync_receipts
  for all to anon, authenticated using (false) with check (false);
create policy metrics_no_client_access on usage.metrics
  for all to anon, authenticated using (false) with check (false);
create policy daily_no_client_access on usage.daily
  for all to anon, authenticated using (false) with check (false);

revoke insert, update, delete, truncate, references, trigger
  on public.feature_flags from anon, authenticated;
