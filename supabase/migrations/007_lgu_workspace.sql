create or replace function public.is_approved_lgu()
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
      and p.role = 'LGU'
      and p.approval = 'Approved'
      and p.municipality_pcode is not null
  );
$$;

revoke all on function public.is_approved_lgu() from public;
grant execute on function public.is_approved_lgu() to authenticated;

create policy "approved LGUs read own reports"
  on public.reports for select to authenticated
  using (
    submitted_by = auth.uid()
    and municipality_pcode = (
      select p.municipality_pcode from public.profiles p where p.id = auth.uid()
    )
    and public.is_approved_lgu()
  );

create policy "approved LGUs read own report items"
  on public.report_items for select to authenticated
  using (
    public.is_approved_lgu()
    and exists (
      select 1 from public.reports r
      where r.id = report_id
        and r.submitted_by = auth.uid()
        and r.municipality_pcode = (
          select p.municipality_pcode from public.profiles p where p.id = auth.uid()
        )
    )
  );

create policy "approved LGUs read own report files"
  on public.report_files for select to authenticated
  using (
    public.is_approved_lgu()
    and exists (
      select 1 from public.reports r
      where r.id = report_id
        and r.submitted_by = auth.uid()
        and r.municipality_pcode = (
          select p.municipality_pcode from public.profiles p where p.id = auth.uid()
        )
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-files', 'report-files', false, 5242880, array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do update
set public = false,
    file_size_limit = 5242880,
    allowed_mime_types = array['application/pdf', 'image/jpeg', 'image/png'];

create policy "approved LGUs upload report attachments"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'report-files'
    and public.is_approved_lgu()
    and split_part(name, '/', 1) = auth.uid()::text
  );

create policy "approved LGUs read linked report attachments"
  on storage.objects for select to authenticated
  using (
    bucket_id = 'report-files'
    and public.is_approved_lgu()
    and exists (
      select 1
      from public.report_files rf
      join public.reports r on r.id = rf.report_id
      where rf.storage_path = name and r.submitted_by = auth.uid()
    )
  );

create policy "approved LGUs remove unlinked report uploads"
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'report-files'
    and public.is_approved_lgu()
    and split_part(name, '/', 1) = auth.uid()::text
    and not exists (
      select 1 from public.report_files rf where rf.storage_path = name
    )
  );

create or replace function public.rpc_lgu_submit_report(
  p_notes text,
  p_items jsonb,
  p_file_path text,
  p_file_name text,
  p_mime_type text,
  p_size_bytes integer
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_municipality text;
  v_report_id bigint;
  v_item jsonb;
  v_item_count integer := 0;
  v_barangay char(12);
  v_stress_code text;
  v_area numeric;
  v_farmers numeric;
  v_season public.season_t;
  v_year smallint;
  v_extension text;
begin
  if not public.is_approved_lgu() then
    raise exception 'An approved LGU account is required to submit a report.';
  end if;

  select p.municipality_pcode into v_municipality
  from public.profiles p
  where p.id = auth.uid();

  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Add at least one barangay observation.';
  end if;
  if jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one barangay observation.';
  end if;
  if length(p_notes) > 2000 then
    raise exception 'Report notes must be 2,000 characters or fewer.';
  end if;
  if nullif(trim(p_file_name), '') is null or length(p_file_name) > 255 then
    raise exception 'The attachment must have a valid file name.';
  end if;
  if p_mime_type is null or p_mime_type not in ('application/pdf', 'image/jpeg', 'image/png')
     or p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 5242880 then
    raise exception 'The attachment must be a PDF, JPG, or PNG no larger than 5 MB.';
  end if;
  if split_part(coalesce(p_file_path, ''), '/', 1) <> auth.uid()::text
     or length(p_file_path) - length(replace(p_file_path, '/', '')) <> 1 then
    raise exception 'The attachment path is invalid.';
  end if;

  v_extension := case p_mime_type
    when 'application/pdf' then '.pdf'
    when 'image/png' then '.png'
    else '.jpg'
  end;
  if right(p_file_path, length(v_extension)) <> v_extension then
    raise exception 'The attachment extension does not match its file type.';
  end if;
  if not exists (
    select 1 from storage.objects o
    where o.bucket_id = 'report-files' and o.name = p_file_path
  ) then
    raise exception 'The uploaded attachment could not be found.';
  end if;

  insert into public.reports (municipality_pcode, submitted_by, notes, status)
  values (v_municipality, auth.uid(), nullif(trim(p_notes), ''), 'Submitted')
  returning id into v_report_id;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_barangay := (v_item->>'barangay_pcode')::char(12);
    v_stress_code := v_item->>'stress_code';
    v_area := (v_item->>'area_ha')::numeric;
    v_farmers := (v_item->>'farmers')::numeric;
    v_season := (v_item->>'season')::public.season_t;
    v_year := (v_item->>'year')::smallint;

    if not exists (
      select 1 from public.barangays b
      where b.adm4_pcode = v_barangay
        and b.municipality_pcode = v_municipality
    ) then
      raise exception 'Every barangay must belong to your assigned municipality.';
    end if;
    if not exists (select 1 from public.stress_types st where st.code = v_stress_code) then
      raise exception 'Choose a valid stress type for each observation.';
    end if;
    if v_area is null or v_area <= 0 or v_area::text in ('NaN', 'Infinity', '-Infinity')
       or v_farmers is null or v_farmers <= 0 or v_farmers::text in ('NaN', 'Infinity', '-Infinity') then
      raise exception 'Area and farmer counts must be positive finite numbers.';
    end if;
    if v_season is null then
      raise exception 'Choose a season for every observation.';
    end if;
    if v_year is null or v_year < 2000 or v_year > 2035 then
      raise exception 'Report year must be between 2000 and 2035.';
    end if;

    insert into public.report_items (
      report_id, barangay_pcode, stress_code, area_ha, farmers, season, year
    ) values (
      v_report_id, v_barangay, v_stress_code, v_area, v_farmers, v_season, v_year
    );
    v_item_count := v_item_count + 1;
  end loop;

  if v_item_count = 0 then
    raise exception 'Add at least one barangay observation.';
  end if;

  insert into public.report_files (
    report_id, storage_path, file_name, mime_type, size_bytes
  ) values (
    v_report_id, p_file_path, p_file_name, p_mime_type, p_size_bytes
  );

  return v_report_id;
end;
$$;

create or replace function public.rpc_lgu_resubmit_report(
  p_report_id bigint,
  p_notes text,
  p_items jsonb
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.reports%rowtype;
  v_municipality text;
  v_item jsonb;
  v_barangay char(12);
  v_stress_code text;
  v_area numeric;
  v_farmers numeric;
  v_season public.season_t;
  v_year smallint;
begin
  if not public.is_approved_lgu() then
    raise exception 'An approved LGU account is required to resubmit a report.';
  end if;
  select p.municipality_pcode into v_municipality
  from public.profiles p
  where p.id = auth.uid();

  select r.* into v_report
  from public.reports r
  where r.id = p_report_id
    and r.submitted_by = auth.uid()
    and r.municipality_pcode = v_municipality
  for update;
  if not found or v_report.status <> 'Returned' then
    raise exception 'Only your returned reports can be edited.';
  end if;
  if p_items is null or jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Add at least one barangay observation.';
  end if;
  if jsonb_array_length(p_items) = 0 then
    raise exception 'Add at least one barangay observation.';
  end if;
  if length(p_notes) > 2000 then
    raise exception 'Report notes must be 2,000 characters or fewer.';
  end if;

  for v_item in select value from jsonb_array_elements(p_items)
  loop
    v_barangay := (v_item->>'barangay_pcode')::char(12);
    v_stress_code := v_item->>'stress_code';
    v_area := (v_item->>'area_ha')::numeric;
    v_farmers := (v_item->>'farmers')::numeric;
    v_season := (v_item->>'season')::public.season_t;
    v_year := (v_item->>'year')::smallint;

    if not exists (
      select 1 from public.barangays b
      where b.adm4_pcode = v_barangay
        and b.municipality_pcode = v_municipality
    ) then
      raise exception 'Every barangay must belong to your assigned municipality.';
    end if;
    if not exists (select 1 from public.stress_types st where st.code = v_stress_code) then
      raise exception 'Choose a valid stress type for each observation.';
    end if;
    if v_area is null or v_area <= 0 or v_area::text in ('NaN', 'Infinity', '-Infinity')
       or v_farmers is null or v_farmers <= 0 or v_farmers::text in ('NaN', 'Infinity', '-Infinity') then
      raise exception 'Area and farmer counts must be positive finite numbers.';
    end if;
    if v_season is null then
      raise exception 'Choose a season for every observation.';
    end if;
    if v_year is null or v_year < 2000 or v_year > 2035 then
      raise exception 'Report year must be between 2000 and 2035.';
    end if;
  end loop;

  delete from public.report_items where report_id = p_report_id;
  for v_item in select value from jsonb_array_elements(p_items)
  loop
    insert into public.report_items (
      report_id, barangay_pcode, stress_code, area_ha, farmers, season, year
    ) values (
      p_report_id,
      (v_item->>'barangay_pcode')::char(12),
      v_item->>'stress_code',
      (v_item->>'area_ha')::numeric,
      (v_item->>'farmers')::numeric,
      (v_item->>'season')::public.season_t,
      (v_item->>'year')::smallint
    );
  end loop;
  update public.reports
  set notes = nullif(trim(p_notes), ''),
      status = 'Submitted',
      submitted_at = now()
  where id = p_report_id;
end;
$$;

revoke all on function public.rpc_lgu_submit_report(text, jsonb, text, text, text, integer) from public;
revoke all on function public.rpc_lgu_resubmit_report(bigint, text, jsonb) from public;
grant execute on function public.rpc_lgu_submit_report(text, jsonb, text, text, text, integer) to authenticated;
grant execute on function public.rpc_lgu_resubmit_report(bigint, text, jsonb) to authenticated;
