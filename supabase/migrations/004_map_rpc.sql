create or replace function public.rpc_map_barangays(
  p_provinces text[],
  p_stress_codes text[] default null
)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  with barangay_stress as (
    select
      b.adm4_pcode,
      b.name as barangay_name,
      b.geom,
      m.name as municipality_name,
      p.name as province_name,
      st.code as stress_code,
      st.label as stress_label,
      st.color as stress_color,
      st.sort_order,
      coalesce(sum(sr.area_ha), 0::numeric) as area_ha,
      coalesce(sum(sr.farmers), 0::numeric) as farmers,
      count(sr.id)::bigint as record_count
    from public.barangays b
    join public.municipalities m
      on m.adm3_pcode = b.municipality_pcode
    join public.provinces p
      on p.adm2_pcode = m.province_pcode
    cross join public.stress_types st
    left join public.stress_records sr
      on sr.barangay_pcode = b.adm4_pcode
      and sr.stress_code = st.code
      and sr.status = 'Published'
    where p.adm2_pcode = any(coalesce(p_provinces, array[]::text[]))
      and b.geom is not null
    group by b.adm4_pcode, b.name, b.geom, m.name, p.name, st.code, st.label, st.color, st.sort_order
  ),
  grouped_barangays as (
    select
      adm4_pcode,
      barangay_name,
      geom,
      municipality_name,
      province_name,
      sum(area_ha) as total_affected_area_ha,
      sum(farmers) as affected_farmers,
      jsonb_agg(
        jsonb_build_object(
          'code', stress_code,
          'label', stress_label,
          'color', stress_color,
          'area_ha', area_ha,
          'farmers', farmers,
          'sort_order', sort_order
        ) order by sort_order
      ) filter (where record_count > 0) as stresses,
      (array_agg(stress_code order by area_ha desc, sort_order))[1] as dominant_code,
      (array_agg(stress_label order by area_ha desc, sort_order))[1] as dominant_label,
      (array_agg(stress_color order by area_ha desc, sort_order))[1] as dominant_color,
      jsonb_agg(stress_code) filter (where record_count > 0) as present_codes
    from barangay_stress
    group by adm4_pcode, barangay_name, geom, municipality_name, province_name
    having sum(record_count) > 0
  )
  select jsonb_build_object(
    'type', 'FeatureCollection',
    'features', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'type', 'Feature',
          'geometry', extensions.ST_AsGeoJSON(
            extensions.ST_SimplifyPreserveTopology(geom, 0.00035)
          )::jsonb,
          'properties', jsonb_build_object(
            'barangay_pcode', adm4_pcode,
            'barangay_name', barangay_name,
            'municipality_name', municipality_name,
            'province_name', province_name,
            'dominant_code', dominant_code,
            'dominant_label', dominant_label,
            'dominant_color', dominant_color,
            'total_affected_area_ha', total_affected_area_ha,
            'affected_farmers', affected_farmers,
            'stresses', stresses
          )
        )
      ),
      '[]'::jsonb
    )
  )
  from grouped_barangays
  where p_stress_codes is null
    or present_codes ?| p_stress_codes;
$$;

grant execute on function public.rpc_map_barangays(text[], text[]) to anon, authenticated;
