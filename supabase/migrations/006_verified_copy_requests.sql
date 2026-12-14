create table public.verified_copy_requests (
  id bigint generated always as identity primary key,
  email text not null check (length(email) <= 254),
  full_name text not null check (length(full_name) between 1 and 160),
  sector text not null check (sector in (
    'Government',
    'Farmer/Agricultural Cooperative',
    'Academe',
    'Researcher',
    'Business/Private',
    'Other'
  )),
  sector_other text,
  purpose text not null check (purpose in (
    'For educational/research use',
    'For policy and planning use',
    'Other'
  )),
  purpose_other text,
  acknowledged boolean not null check (acknowledged),
  request_scope jsonb not null default '{}'::jsonb,
  status text not null default 'Pending' check (status in ('Pending', 'Fulfilled', 'Declined')),
  decision_note text,
  decided_by uuid references public.profiles(id),
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  check ((sector = 'Other') = (nullif(trim(sector_other), '') is not null)),
  check ((purpose = 'Other') = (nullif(trim(purpose_other), '') is not null))
);

alter table public.verified_copy_requests enable row level security;
revoke all on table public.verified_copy_requests from anon, authenticated;
grant select on table public.verified_copy_requests to authenticated;
create index verified_copy_requests_status_created_idx
  on public.verified_copy_requests (status, created_at desc);

create policy "approved admins read verified copy requests"
  on public.verified_copy_requests for select to authenticated
  using (public.is_approved_admin());

create or replace function public.rpc_request_verified_copy(
  p_email text,
  p_name text,
  p_sector text,
  p_sector_other text,
  p_purpose text,
  p_purpose_other text,
  p_acknowledged boolean,
  p_scope jsonb default '{}'::jsonb
)
returns bigint
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_request_id bigint;
  v_recent_requests integer;
begin
  if p_email is null
    or length(trim(p_email)) > 254
    or trim(p_email) !~* '^[A-Z0-9.!#$%&''*+/=?^_`{|}~-]+@[A-Z0-9-]+(\.[A-Z0-9-]+)+$'
  then
    raise exception 'Enter a valid email address.';
  end if;
  if p_name is null or length(trim(p_name)) not between 1 and 160 then
    raise exception 'Name is required and must be at most 160 characters.';
  end if;
  if p_sector not in (
    'Government',
    'Farmer/Agricultural Cooperative',
    'Academe',
    'Researcher',
    'Business/Private',
    'Other'
  ) then
    raise exception 'Select a valid sector.';
  end if;
  if p_sector = 'Other' and (p_sector_other is null or length(trim(p_sector_other)) not between 1 and 120) then
    raise exception 'Please specify the selected sector.';
  end if;
  if p_purpose not in (
    'For educational/research use',
    'For policy and planning use',
    'Other'
  ) then
    raise exception 'Select a valid purpose.';
  end if;
  if p_purpose = 'Other' and (p_purpose_other is null or length(trim(p_purpose_other)) not between 1 and 500) then
    raise exception 'Please specify the selected purpose.';
  end if;
  if p_acknowledged is distinct from true then
    raise exception 'The acknowledgement must be accepted before submitting.';
  end if;
  if p_scope is null or jsonb_typeof(p_scope) <> 'object' then
    raise exception 'Request scope must be an object.';
  end if;
  if p_scope->>'level' = 'municipality' then
    if not exists (
      select 1
      from public.municipalities m
      where m.adm3_pcode = p_scope->>'municipality_pcode'
        and m.province_pcode = p_scope->>'province_pcode'
    ) then
      raise exception 'Select a valid municipality and matching province for this request.';
    end if;
  elsif p_scope->>'level' = 'province' then
    if p_scope->>'municipality_pcode' is not null
      or not exists (
        select 1 from public.provinces p
        where p.adm2_pcode = p_scope->>'province_pcode'
      )
    then
      raise exception 'Select a valid province-wide request scope.';
    end if;
  else
    raise exception 'Request scope must be municipality or province level.';
  end if;
  if octet_length(p_scope::text) > 2000 then
    raise exception 'Request scope is too large.';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(lower(trim(p_email)), 0));
  select count(*)::integer into v_recent_requests
  from public.verified_copy_requests
  where email = lower(trim(p_email))
    and created_at >= now() - interval '1 day';
  if v_recent_requests >= 5 then
    raise exception 'Too many requests were submitted for this email today. Please try again later.';
  end if;

  insert into public.verified_copy_requests (
    email, full_name, sector, sector_other, purpose, purpose_other,
    acknowledged, request_scope
  )
  values (
    lower(trim(p_email)),
    trim(p_name),
    p_sector,
    case when p_sector = 'Other' then trim(p_sector_other) else null end,
    p_purpose,
    case when p_purpose = 'Other' then trim(p_purpose_other) else null end,
    true,
    p_scope
  )
  returning id into v_request_id;

  insert into public.audit_log (actor_id, action, detail)
  values (
    auth.uid(),
    'verified_copy_requested',
    jsonb_build_object('request_id', v_request_id)::text
  );

  return v_request_id;
end;
$$;

create or replace function public.rpc_admin_decide_verified_copy_request(
  p_request_id bigint,
  p_status text,
  p_note text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.is_approved_admin() then
    raise exception 'Only an approved administrator can decide verified-copy requests.';
  end if;
  if p_status not in ('Fulfilled', 'Declined') then
    raise exception 'Decision must be Fulfilled or Declined.';
  end if;
  if nullif(trim(p_note), '') is null then
    raise exception 'A decision note is required.';
  end if;

  update public.verified_copy_requests
  set status = p_status,
      decision_note = trim(p_note),
      decided_by = auth.uid(),
      decided_at = now()
  where id = p_request_id
    and status = 'Pending';

  if not found then
    raise exception 'The request does not exist or has already been decided.';
  end if;

  insert into public.audit_log (actor_id, action, detail)
  values (
    auth.uid(),
    'verified_copy_' || lower(p_status),
    jsonb_build_object(
      'request_id', p_request_id,
      'status', p_status,
      'note', trim(p_note)
    )::text
  );
end;
$$;

revoke all on function public.rpc_request_verified_copy(text, text, text, text, text, text, boolean, jsonb) from public;
grant execute on function public.rpc_request_verified_copy(text, text, text, text, text, text, boolean, jsonb) to anon, authenticated;
revoke all on function public.rpc_admin_decide_verified_copy_request(bigint, text, text) from public;
grant execute on function public.rpc_admin_decide_verified_copy_request(bigint, text, text) to authenticated;
