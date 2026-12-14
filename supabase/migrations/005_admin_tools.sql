create or replace function public.is_approved_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'Admin'
      and p.approval = 'Approved'
  );
$$;

revoke all on function public.is_approved_admin() from public;
grant execute on function public.is_approved_admin() to authenticated;

alter table public.profiles add column if not exists email text;

update public.profiles p
set email = u.email
from auth.users u
where u.id = p.id
  and p.email is distinct from u.email;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, role, municipality_pcode, approval)
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    'LGU',
    nullif(new.raw_user_meta_data->>'municipality_pcode', ''),
    'Pending'
  );
  return new;
end;
$$;

create policy "admin read all profiles"
  on public.profiles for select to authenticated
  using (public.is_approved_admin());
create policy "admin read all stress records"
  on public.stress_records for select to authenticated
  using (public.is_approved_admin());
create policy "admin read all reports"
  on public.reports for select to authenticated
  using (public.is_approved_admin());
create policy "admin read all report items"
  on public.report_items for select to authenticated
  using (public.is_approved_admin());
create policy "admin read all report files"
  on public.report_files for select to authenticated
  using (public.is_approved_admin());
create policy "admin read audit log"
  on public.audit_log for select to authenticated
  using (public.is_approved_admin());
create policy "approved admins read report file objects"
  on storage.objects for select to authenticated
  using (bucket_id = 'report-files' and public.is_approved_admin());

create or replace function public.rpc_admin_decide_application(
  p_user_id uuid,
  p_approval public.approval_status,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous public.approval_status;
begin
  if not public.is_approved_admin() then
    raise exception 'Only an approved administrator can decide registration applications.';
  end if;
  if p_approval not in ('Approved', 'Rejected') then
    raise exception 'Application decisions must be Approved or Rejected.';
  end if;

  select approval into v_previous
  from public.profiles
  where id = p_user_id
  for update;
  if not found then
    raise exception 'The requested profile does not exist.';
  end if;

  update public.profiles
  set approval = p_approval
  where id = p_user_id;

  insert into public.audit_log (actor_id, action, detail)
  values (
    auth.uid(),
    'registration_' || lower(p_approval::text),
    jsonb_build_object(
      'user_id', p_user_id,
      'previous_approval', v_previous,
      'approval', p_approval,
      'note', nullif(trim(p_note), '')
    )::text
  );
end;
$$;

create or replace function public.rpc_admin_decide_report(
  p_report_id bigint,
  p_decision text,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.reports%rowtype;
  v_items integer;
begin
  if not public.is_approved_admin() then
    raise exception 'Only an approved administrator can review LGU reports.';
  end if;
  if p_decision not in ('publish', 'return') then
    raise exception 'Decision must be publish or return.';
  end if;
  if nullif(trim(p_note), '') is null then
    raise exception 'A review note is required.';
  end if;

  select * into v_report
  from public.reports
  where id = p_report_id
  for update;
  if not found then
    raise exception 'The report does not exist.';
  end if;
  if v_report.status not in ('Submitted', 'Returned') then
    raise exception 'Only submitted or returned reports can be decided.';
  end if;

  if p_decision = 'publish' then
    insert into public.stress_records (
      barangay_pcode, stress_code, area_ha, farmers, season, year,
      report_item_id, status
    )
    select
      ri.barangay_pcode, ri.stress_code, ri.area_ha, ri.farmers, ri.season, ri.year,
      ri.id, 'Published'
    from public.report_items ri
    where ri.report_id = p_report_id;

    get diagnostics v_items = row_count;
    if v_items = 0 then
      raise exception 'The report has no items to publish.';
    end if;

    update public.reports
    set status = 'Published',
        reviewed_by = auth.uid(),
        review_notes = trim(p_note),
        decided_at = now()
    where id = p_report_id;
  else
    update public.reports
    set status = 'Returned',
        reviewed_by = auth.uid(),
        review_notes = trim(p_note),
        decided_at = now()
    where id = p_report_id;
  end if;

  insert into public.audit_log (actor_id, report_id, action, detail)
  values (
    auth.uid(),
    p_report_id,
    'report_' || p_decision,
    jsonb_build_object(
      'previous_status', v_report.status,
      'new_status', case when p_decision = 'publish' then 'Published' else 'Returned' end,
      'items_published', case when p_decision = 'publish' then v_items else 0 end,
      'note', trim(p_note)
    )::text
  );
end;
$$;

create or replace function public.rpc_admin_update_stress_record(
  p_record_id bigint,
  p_area_ha numeric,
  p_farmers numeric
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_record public.stress_records%rowtype;
begin
  if not public.is_approved_admin() then
    raise exception 'Only an approved administrator can edit stress records.';
  end if;
  if p_area_ha is null or p_area_ha < 0 or p_farmers is null or p_farmers < 0 then
    raise exception 'Area and farmer values must be zero or greater.';
  end if;

  select * into v_record
  from public.stress_records
  where id = p_record_id
  for update;
  if not found then
    raise exception 'The stress record does not exist.';
  end if;

  update public.stress_records
  set area_ha = p_area_ha,
      farmers = p_farmers
  where id = p_record_id;

  insert into public.audit_log (actor_id, action, detail)
  values (
    auth.uid(),
    'stress_record_edit',
    jsonb_build_object(
      'record_id', v_record.id,
      'dataset_id', v_record.dataset_id,
      'report_item_id', v_record.report_item_id,
      'barangay_pcode', v_record.barangay_pcode,
      'stress_code', v_record.stress_code,
      'before', jsonb_build_object('area_ha', v_record.area_ha, 'farmers', v_record.farmers),
      'after', jsonb_build_object('area_ha', p_area_ha, 'farmers', p_farmers)
    )::text
  );
end;
$$;

create or replace function public.rpc_admin_replace_dataset_records(
  p_dataset_id bigint,
  p_records jsonb,
  p_source_name text
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_deleted integer;
  v_inserted integer;
  v_before jsonb;
  v_after jsonb;
  v_changes jsonb;
begin
  if not public.is_approved_admin() then
    raise exception 'Only an approved administrator can replace dataset records.';
  end if;
  if p_records is null or jsonb_typeof(p_records) <> 'array' or jsonb_array_length(p_records) = 0 then
    raise exception 'The upload must contain at least one stress record.';
  end if;
  if nullif(trim(p_source_name), '') is null then
    raise exception 'The source CSV filename is required for the audit log.';
  end if;
  if jsonb_array_length(p_records) > 50000 then
    raise exception 'The upload exceeds the 50,000-record limit.';
  end if;
  if not exists (select 1 from public.datasets where id = p_dataset_id) then
    raise exception 'The selected dataset does not exist.';
  end if;

  if exists (
    select 1
    from jsonb_to_recordset(p_records) as r(
      barangay_pcode text, stress_code text, area_ha numeric, farmers numeric
    )
    where r.barangay_pcode !~ '^PH[0-9]{10}$'
       or r.stress_code not in ('F', 'S', 'D', 'FD', 'FS', 'SD', 'FSD')
       or r.area_ha is null or r.area_ha < 0
       or r.farmers is null or r.farmers < 0
       or (r.area_ha = 0 and r.farmers = 0)
  ) then
    raise exception 'The upload contains an invalid code or numeric value.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_records) as r(
      barangay_pcode text, stress_code text, area_ha numeric, farmers numeric
    )
    group by r.barangay_pcode, r.stress_code
    having count(*) > 1
  ) then
    raise exception 'The upload contains duplicate barangay and stress-type rows.';
  end if;
  if exists (
    select 1
    from jsonb_to_recordset(p_records) as r(
      barangay_pcode text, stress_code text, area_ha numeric, farmers numeric
    )
    left join public.barangays b on b.adm4_pcode = r.barangay_pcode
    where b.adm4_pcode is null
  ) then
    raise exception 'The upload contains barangay codes that are not present in the boundary reference table.';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'stress_code', t.stress_code,
    'record_count', t.record_count,
    'area_ha', t.area_ha,
    'farmers', t.farmers
  ) order by t.stress_code), '[]'::jsonb)
  into v_before
  from (
    select stress_code, count(*)::bigint as record_count,
           sum(area_ha) as area_ha, sum(farmers) as farmers
    from public.stress_records
    where dataset_id = p_dataset_id
    group by stress_code
  ) t;

  select coalesce(jsonb_agg(jsonb_build_object(
    'barangay_pcode', coalesce(d.old_pcode, d.new_pcode),
    'stress_code', coalesce(d.old_code, d.new_code),
    'before', case when d.old_id is null then null
      else jsonb_build_object('area_ha', d.old_area, 'farmers', d.old_farmers) end,
    'after', case when d.new_code is null then null
      else jsonb_build_object('area_ha', d.new_area, 'farmers', d.new_farmers) end
  ) order by coalesce(d.old_pcode, d.new_pcode), coalesce(d.old_code, d.new_code)), '[]'::jsonb)
  into v_changes
  from (
    select
      old_record.id as old_id,
      old_record.barangay_pcode as old_pcode,
      old_record.stress_code as old_code,
      old_record.area_ha as old_area,
      old_record.farmers as old_farmers,
      new_record.barangay_pcode as new_pcode,
      new_record.stress_code as new_code,
      new_record.area_ha as new_area,
      new_record.farmers as new_farmers
    from (
      select id, barangay_pcode, stress_code, area_ha, farmers
      from public.stress_records
      where dataset_id = p_dataset_id
    ) old_record
    full join jsonb_to_recordset(p_records) as new_record(
      barangay_pcode text, stress_code text, area_ha numeric, farmers numeric
    )
      on old_record.barangay_pcode = new_record.barangay_pcode
      and old_record.stress_code = new_record.stress_code
  ) d
  where d.old_id is null
     or d.new_code is null
     or d.old_area is distinct from d.new_area
     or d.old_farmers is distinct from d.new_farmers;

  delete from public.stress_records where dataset_id = p_dataset_id;
  get diagnostics v_deleted = row_count;

  insert into public.stress_records (
    barangay_pcode, stress_code, area_ha, farmers, dataset_id, status
  )
  select r.barangay_pcode, r.stress_code, r.area_ha, r.farmers, p_dataset_id, 'Published'
  from jsonb_to_recordset(p_records) as r(
    barangay_pcode text, stress_code text, area_ha numeric, farmers numeric
  );
  get diagnostics v_inserted = row_count;

  select coalesce(jsonb_agg(jsonb_build_object(
    'stress_code', t.stress_code,
    'record_count', t.record_count,
    'area_ha', t.area_ha,
    'farmers', t.farmers
  ) order by t.stress_code), '[]'::jsonb)
  into v_after
  from (
    select stress_code, count(*)::bigint as record_count,
           sum(area_ha) as area_ha, sum(farmers) as farmers
    from public.stress_records
    where dataset_id = p_dataset_id
    group by stress_code
  ) t;

  insert into public.audit_log (actor_id, action, detail)
  values (
    auth.uid(),
    'dataset_replaced',
    jsonb_build_object(
      'dataset_id', p_dataset_id,
      'source_file', trim(p_source_name),
      'previous_record_count', v_deleted,
      'new_record_count', v_inserted,
      'previous_totals_by_stress', v_before,
      'new_totals_by_stress', v_after,
      'changed_rows', v_changes
    )::text
  );
  return v_inserted;
end;
$$;

revoke all on function public.rpc_admin_decide_application(uuid, public.approval_status, text) from public;
revoke all on function public.rpc_admin_decide_report(bigint, text, text) from public;
revoke all on function public.rpc_admin_update_stress_record(bigint, numeric, numeric) from public;
revoke all on function public.rpc_admin_replace_dataset_records(bigint, jsonb, text) from public;
grant execute on function public.rpc_admin_decide_application(uuid, public.approval_status, text) to authenticated;
grant execute on function public.rpc_admin_decide_report(bigint, text, text) to authenticated;
grant execute on function public.rpc_admin_update_stress_record(bigint, numeric, numeric) to authenticated;
grant execute on function public.rpc_admin_replace_dataset_records(bigint, jsonb, text) to authenticated;
