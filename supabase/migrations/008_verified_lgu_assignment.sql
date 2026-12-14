alter table public.profiles
  add column if not exists requested_municipality_pcode text
    references public.municipalities(adm3_pcode);

update public.profiles p
set requested_municipality_pcode = coalesce(
      p.requested_municipality_pcode,
      p.municipality_pcode,
      nullif(u.raw_user_meta_data->>'requested_municipality_pcode', ''),
      nullif(u.raw_user_meta_data->>'municipality_pcode', '')
    ),
    municipality_pcode = null
from auth.users u
where p.id = u.id
  and p.role = 'LGU'
  and p.approval in ('Pending', 'Rejected')
  and (
    p.municipality_pcode is not null
    or nullif(u.raw_user_meta_data->>'requested_municipality_pcode', '') is not null
    or nullif(u.raw_user_meta_data->>'municipality_pcode', '') is not null
  );

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (
    id, email, full_name, role, municipality_pcode,
    requested_municipality_pcode, approval
  )
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', new.email),
    'LGU',
    null,
    nullif(new.raw_user_meta_data->>'requested_municipality_pcode', ''),
    'Pending'
  );
  return new;
end;
$$;

drop function if exists public.rpc_admin_decide_application(
  uuid, public.approval_status, text
);

create function public.rpc_admin_decide_application(
  p_user_id uuid,
  p_approval public.approval_status,
  p_note text default null,
  p_municipality_pcode text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_previous public.approval_status;
  v_role public.user_role;
  v_requested_municipality text;
  v_assigned_municipality text;
begin
  if not public.is_approved_admin() then
    raise exception 'Only an approved administrator can decide registration applications.';
  end if;
  if p_approval is null or p_approval not in ('Approved', 'Rejected') then
    raise exception 'Application decisions must be Approved or Rejected.';
  end if;
  if length(p_note) > 2000 then
    raise exception 'Decision notes must be 2,000 characters or fewer.';
  end if;

  select approval, role, requested_municipality_pcode
  into v_previous, v_role, v_requested_municipality
  from public.profiles
  where id = p_user_id
  for update;
  if not found then
    raise exception 'The requested profile does not exist.';
  end if;
  if v_role <> 'LGU' then
    raise exception 'Only LGU registration applications can be decided here.';
  end if;

  if p_approval = 'Approved' then
    v_assigned_municipality := nullif(trim(p_municipality_pcode), '');
    if v_assigned_municipality is null then
      raise exception 'Select the municipality verified by the administrator.';
    end if;
    if not exists (
      select 1 from public.municipalities
      where adm3_pcode = v_assigned_municipality
    ) then
      raise exception 'The assigned municipality does not exist.';
    end if;
  else
    v_assigned_municipality := null;
  end if;

  update public.profiles
  set approval = p_approval,
      municipality_pcode = v_assigned_municipality
  where id = p_user_id;

  insert into public.audit_log (actor_id, action, detail)
  values (
    auth.uid(),
    'registration_' || lower(p_approval::text),
    jsonb_build_object(
      'user_id', p_user_id,
      'previous_approval', v_previous,
      'approval', p_approval,
      'requested_municipality_pcode', v_requested_municipality,
      'assigned_municipality_pcode', v_assigned_municipality,
      'note', nullif(trim(p_note), '')
    )::text
  );
end;
$$;

revoke all on function public.rpc_admin_decide_application(
  uuid, public.approval_status, text, text
) from public;
grant execute on function public.rpc_admin_decide_application(
  uuid, public.approval_status, text, text
) to authenticated;
