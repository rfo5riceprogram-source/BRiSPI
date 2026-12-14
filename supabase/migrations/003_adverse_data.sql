create or replace view public.v_municipality_totals
with (security_invoker = true)
as
with municipality_stress_totals as (
  select
    m.adm3_pcode as municipality_pcode,
    st.code as stress_code,
    st.label as stress_label,
    st.color as stress_color,
    st.sort_order,
    coalesce(sum(sr.area_ha), 0::numeric) as area_ha,
    coalesce(sum(sr.farmers), 0::numeric) as farmers,
    count(sr.id)::bigint as record_count
  from public.municipalities m
  cross join public.stress_types st
  left join public.barangays b
    on b.municipality_pcode = m.adm3_pcode
  left join public.stress_records sr
    on sr.barangay_pcode = b.adm4_pcode
    and sr.stress_code = st.code
    and sr.status = 'Published'
  group by m.adm3_pcode, st.code, st.label, st.color, st.sort_order
),
municipality_totals as (
  select
    m.adm3_pcode as municipality_pcode,
    m.name as municipality_name,
    p.adm2_pcode as province_pcode,
    p.name as province_name,
    coalesce(sum(mst.area_ha), 0::numeric) as total_affected_area_ha,
    coalesce(sum(mst.farmers), 0::numeric) as affected_farmers,
    coalesce(sum(mst.record_count), 0)::bigint as record_count,
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'code', mst.stress_code,
          'label', mst.stress_label,
          'color', mst.stress_color,
          'sort_order', mst.sort_order,
          'area_ha', mst.area_ha,
          'farmers', mst.farmers,
          'record_count', mst.record_count
        ) order by mst.sort_order
      ) filter (where mst.stress_code is not null),
      '[]'::jsonb
    ) as stress_breakdown,
    coalesce((
      select string_agg(b.name, ' ' order by b.name)
      from public.barangays b
      where b.municipality_pcode = m.adm3_pcode
    ), '') as barangay_names
  from public.municipalities m
  join public.provinces p
    on p.adm2_pcode = m.province_pcode
  left join municipality_stress_totals mst
    on mst.municipality_pcode = m.adm3_pcode
  group by m.adm3_pcode, m.name, p.adm2_pcode, p.name
)
select * from municipality_totals;

create or replace view public.v_barangay_stress
with (security_invoker = true)
as
with barangay_stress_totals as (
  select
    b.adm4_pcode as barangay_pcode,
    st.code as stress_code,
    st.label as stress_label,
    st.color as stress_color,
    st.sort_order,
    coalesce(sum(sr.area_ha), 0::numeric) as area_ha,
    coalesce(sum(sr.farmers), 0::numeric) as farmers,
    count(sr.id)::bigint as record_count
  from public.barangays b
  cross join public.stress_types st
  left join public.stress_records sr
    on sr.barangay_pcode = b.adm4_pcode
    and sr.stress_code = st.code
    and sr.status = 'Published'
  group by b.adm4_pcode, st.code, st.label, st.color, st.sort_order
)
select
  b.adm4_pcode as barangay_pcode,
  b.municipality_pcode,
  b.name as barangay_name,
  coalesce(sum(bst.area_ha), 0::numeric) as total_affected_area_ha,
  coalesce(sum(bst.farmers), 0::numeric) as affected_farmers,
  coalesce(sum(bst.record_count), 0)::bigint as record_count,
  coalesce(
    jsonb_agg(
      jsonb_build_object(
        'code', bst.stress_code,
        'label', bst.stress_label,
        'color', bst.stress_color,
        'sort_order', bst.sort_order,
        'area_ha', bst.area_ha,
        'farmers', bst.farmers,
        'record_count', bst.record_count
      ) order by bst.sort_order
    ) filter (where bst.stress_code is not null),
    '[]'::jsonb
  ) as stress_breakdown
from public.barangays b
left join barangay_stress_totals bst
  on bst.barangay_pcode = b.adm4_pcode
group by b.adm4_pcode, b.municipality_pcode, b.name;

create or replace function public.rpc_adverse_summary(
  p_province_pcode text default null,
  p_stress_code text default null,
  p_search text default null
)
returns table (
  municipality_count bigint,
  affected_area_ha numeric,
  affected_farmers numeric
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    count(*)::bigint as municipality_count,
    coalesce(sum(
      case when p_stress_code is null then totals.total_affected_area_ha
      else (
        select coalesce(sum((stress->>'area_ha')::numeric), 0::numeric)
        from jsonb_array_elements(totals.stress_breakdown) as breakdown(stress)
        where breakdown.stress->>'code' = p_stress_code
      ) end
    ), 0::numeric) as affected_area_ha,
    coalesce(sum(
      case when p_stress_code is null then totals.affected_farmers
      else (
        select coalesce(sum((stress->>'farmers')::numeric), 0::numeric)
        from jsonb_array_elements(totals.stress_breakdown) as breakdown(stress)
        where breakdown.stress->>'code' = p_stress_code
      ) end
    ), 0::numeric) as affected_farmers
  from public.v_municipality_totals totals
  where totals.record_count > 0
    and (p_province_pcode is null or totals.province_pcode = p_province_pcode)
    and (
      nullif(trim(p_search), '') is null
      or strpos(lower(totals.municipality_name), lower(trim(p_search))) > 0
      or strpos(lower(totals.province_name), lower(trim(p_search))) > 0
      or strpos(lower(totals.barangay_names), lower(trim(p_search))) > 0
    )
    and (
      p_stress_code is null
      or exists (
        select 1
        from jsonb_array_elements(totals.stress_breakdown) as breakdown(stress)
        where breakdown.stress->>'code' = p_stress_code
          and (breakdown.stress->>'record_count')::bigint > 0
      )
    );
$$;

grant select on public.v_municipality_totals to anon, authenticated;
grant select on public.v_barangay_stress to anon, authenticated;
grant execute on function public.rpc_adverse_summary(text, text, text) to anon, authenticated;
