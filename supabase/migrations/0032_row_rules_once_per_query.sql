-- 0032 · Row rules check the signed-in person once per query (Chris, 11 Dec 2026). 0001–0031 stay as they are.
-- Test: tests/isolated/row-rules-once-per-query.test.ts.
-- 0029 did this for audit_log and the Phase 2 tables. This does every rule left but one: the Phase 1 tables and the
-- public website upload rule on storage.objects (files_select stays; see Files below). Each call to a helper that
-- answers the same for every row of a query (auth.uid, app_role, is_org_staff, is_staff, current_sub_company,
-- company_today; all stable, no arguments) is wrapped in a sub-select, so Postgres runs it once per query instead of
-- once per row. Helpers that take a column (is_job_member, can_read_file, shares_job_with, can_create_file,
-- can_write_object, ...) answer per row and stay.
-- Every condition is otherwise word for word what it was: who can read or write what is unchanged.

-- ───────────────────────── Company settings ─────────────────────────
alter policy company_settings_select on public.company_settings
  using ((select public.is_org_staff()));
alter policy company_settings_update on public.company_settings
  using ((select public.app_role()) = 'owner')
  with check ((select public.app_role()) = 'owner');

alter policy company_financial_settings_select on public.company_financial_settings
  using ((select public.is_org_staff()));
alter policy company_financial_settings_update on public.company_financial_settings
  using ((select public.app_role()) = 'owner')
  with check ((select public.app_role()) = 'owner');

alter policy company_identifiers_select on public.company_identifiers
  using ((select public.app_role()) is not null and ((select public.is_org_staff()) or show_on_website or show_on_documents));
alter policy company_identifiers_insert on public.company_identifiers
  with check ((select public.app_role()) = 'owner');
alter policy company_identifiers_update on public.company_identifiers
  using ((select public.app_role()) = 'owner')
  with check ((select public.app_role()) = 'owner');
alter policy company_identifiers_delete on public.company_identifiers
  using ((select public.app_role()) = 'owner');

alter policy labor_rates_select on public.labor_rates
  using ((select public.is_org_staff()));
alter policy labor_rates_insert on public.labor_rates
  with check ((select public.app_role()) = 'owner');
alter policy labor_rates_delete on public.labor_rates
  using ((select public.app_role()) = 'owner' and effective_from > (select public.company_today()));

-- ───────────────────────── People ─────────────────────────
alter policy profiles_select on public.profiles
  using (
    (select public.app_role()) is not null
    and (
      id = (select auth.uid())
      or (select public.is_org_staff())
      or ((select public.is_staff()) and role = any (array['owner', 'office', 'crew_lead', 'crew']::public.app_role[]))
      or (sub_company_id is not null and sub_company_id = (select public.current_sub_company()))
    )
  );
alter policy profiles_update_self on public.profiles
  using ((select public.app_role()) is not null and id = (select auth.uid()))
  with check (id = (select auth.uid()));

alter policy profile_contacts_select on public.profile_contacts
  using ((select public.app_role()) is not null and (profile_id = (select auth.uid()) or (select public.is_org_staff())));
alter policy profile_contacts_update on public.profile_contacts
  using ((select public.app_role()) is not null and (profile_id = (select auth.uid()) or (select public.is_org_staff())))
  with check (profile_id = (select auth.uid()) or (select public.is_org_staff()));

alter policy sub_companies_select on public.sub_companies
  using ((select public.is_org_staff()) or id = (select public.current_sub_company()));
alter policy sub_companies_insert on public.sub_companies
  with check ((select public.is_org_staff()));
alter policy sub_companies_update on public.sub_companies
  using ((select public.is_org_staff()))
  with check ((select public.is_org_staff()));

alter policy invitations_select on public.invitations
  using ((select public.is_org_staff()));

-- ───────────────────────── Jobs ─────────────────────────
alter policy jobs_select on public.jobs
  using ((select public.is_org_staff()) or public.is_job_member(id));
alter policy jobs_insert on public.jobs
  with check ((select public.is_org_staff()));
alter policy jobs_update on public.jobs
  using ((select public.is_org_staff()))
  with check ((select public.is_org_staff()));

alter policy job_members_select on public.job_members
  using ((select public.is_org_staff()) or public.is_job_member(job_id));

-- ───────────────────────── Files ─────────────────────────
-- files_select stays as 0004 wrote it. files_insert checks a copy's original with a sub-query on files, which
-- Postgres reads under files_select; if files_select held a sub-query too, Postgres would refuse every signed-in
-- upload as infinite recursion (42P17). Its first check, can_read_file(id), runs per row regardless.
alter policy files_insert on public.files
  with check (
    uploaded_by = (select auth.uid())
    and status = 'pending'
    and public.can_create_file(bucket, job_id, audience)
    and (
      derivative_of is null
      or exists (
        select 1 from public.files o
        where o.id = files.derivative_of
          and o.uploaded_by = (select auth.uid())
          and o.audience = files.audience
          and o.job_id is not distinct from files.job_id
      )
    )
  );
alter policy files_mark_ready on public.files
  using (uploaded_by = (select auth.uid()) and status = 'pending' and (select public.app_role()) is not null)
  with check (uploaded_by = (select auth.uid()) and status = 'ready');

alter policy file_grants_select on public.file_grants
  using (
    (select public.is_org_staff())
    or (
      (select public.app_role()) is not null
      and (user_id = (select auth.uid()) or (sub_company_id is not null and sub_company_id = (select public.current_sub_company())))
    )
  );
alter policy file_grants_insert on public.file_grants
  with check ((select public.is_org_staff()));
alter policy file_grants_delete on public.file_grants
  using ((select public.is_org_staff()));

alter policy public_site_write on storage.objects
  with check (
    bucket_id = 'public-site' and (select public.is_org_staff())
    and name !~ '/original$'
    and public.can_write_object(bucket_id, name)
  );

-- ───────────────────────── Notifications and email ─────────────────────────
alter policy notifications_select on public.notifications
  using ((select public.app_role()) is not null and recipient_id = (select auth.uid()));
alter policy notifications_mark_read on public.notifications
  using ((select public.app_role()) is not null and recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

alter policy notification_prefs_select on public.notification_prefs
  using ((select public.app_role()) is not null and user_id = (select auth.uid()));
alter policy notification_prefs_insert on public.notification_prefs
  with check ((select public.app_role()) is not null and user_id = (select auth.uid()));
alter policy notification_prefs_update on public.notification_prefs
  using ((select public.app_role()) is not null and user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

alter policy outbound_operations_owner_select on public.outbound_operations
  using ((select public.app_role()) = 'owner');
