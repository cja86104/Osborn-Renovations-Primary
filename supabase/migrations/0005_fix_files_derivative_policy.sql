-- 0005 · Fix: derivative rows were always refused
-- In 0004's files_insert policy, the unqualified "derivative_of" inside the EXISTS subquery bound to
-- the subquery's own alias (o.derivative_of) instead of the row being inserted, so no photo derivative
-- could ever be created. Qualify it with the table name so it refers to the new row.

drop policy files_insert on public.files;

create policy files_insert on public.files for insert to authenticated
  with check (
    uploaded_by = auth.uid() and status = 'pending'
    and public.can_create_file(bucket, job_id, audience)
    and (files.derivative_of is null or exists (
      select 1 from public.files o
      where o.id = files.derivative_of
        and o.uploaded_by = auth.uid()
        and o.audience = files.audience
        and o.job_id is not distinct from files.job_id))
  );
