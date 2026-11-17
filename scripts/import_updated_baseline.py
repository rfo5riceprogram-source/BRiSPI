"""Validate or replace the Baseline 2022/2023 records and barangay boundaries.

Dry run:
  python scripts/import_updated_baseline.py --geojson "E:\\path\\barangay_wgs84.geojson"

Apply (requires a private DATABASE_URL and exactly one approved Admin, or --actor-id):
  python scripts/import_updated_baseline.py --geojson "E:\\path\\barangay_wgs84.geojson" \
    --apply --confirm-replace-baseline
"""
import argparse
import csv
import json
import os
import re
import sys
from collections import defaultdict
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
from pathlib import Path

from shapely.geometry import shape

PROVINCES = {
    "PH05005": "Albay",
    "PH05016": "Camarines Norte",
    "PH05017": "Camarines Sur",
    "PH05020": "Catanduanes",
    "PH05041": "Masbate",
    "PH05062": "Sorsogon",
}
CSV_FILES = (
    "albay.csv",
    "camarines-norte.csv",
    "camarines-sur.csv",
    "catanduanes.csv",
    "masbate.csv",
    "sorsogon.csv",
)
CATEGORIES = (
    ("F", "Flood_No", "Flood_Area"),
    ("S", "Salt_Aff_No", "Salt_Aff_Area"),
    ("D", "Drought_No", "Drought_Area"),
    ("FD", "FD_No", "FD_Area"),
    ("FS", "FS_No", "FS_Area"),
    ("SD", "DS_No", "DS_Area"),
    ("FSD", "MS_No", "MS_Area"),
)
CENT = Decimal("0.01")
TENTH = Decimal("0.1")


def fail(message):
    raise ValueError(message)


def decimal_value(value, filename, line, column):
    text = (value or "").strip().replace(",", "")
    if text in ("", "-"):
        return Decimal(0)
    try:
        result = Decimal(text)
    except InvalidOperation as error:
        raise ValueError(
            f"{filename} row {line}: {column} is not numeric: {text!r}"
        ) from error
    if not result.is_finite() or result < 0:
        fail(f"{filename} row {line}: {column} must be a finite non-negative value.")
    return result


def rounded(value, places):
    return value.quantize(places, rounding=ROUND_HALF_UP)


def validate_inputs(csv_dir, geojson_path):
    csv_dir = Path(csv_dir)
    geojson_path = Path(geojson_path)
    missing_files = [name for name in CSV_FILES if not (csv_dir / name).is_file()]
    if missing_files:
        fail(f"Missing province CSV file(s): {', '.join(missing_files)}")
    if not geojson_path.is_file():
        fail(f"Boundary file not found: {geojson_path}")

    with geojson_path.open(encoding="utf-8-sig") as source:
        geojson = json.load(source)
    if geojson.get("type") != "FeatureCollection":
        fail("The boundary file must be a GeoJSON FeatureCollection.")
    crs_name = (
        geojson.get("crs", {})
        .get("properties", {})
        .get("name", "")
        .strip()
        .upper()
    )
    if crs_name and not (
        crs_name.endswith("CRS84")
        or crs_name.endswith("EPSG::4326")
        or crs_name.endswith("EPSG:4326")
    ):
        fail(f"Boundary CRS must be WGS84 longitude/latitude; found {crs_name!r}.")

    provinces = {}
    municipalities = {}
    boundaries = {}
    for index, feature in enumerate(geojson.get("features", []), 1):
        properties = feature.get("properties") or {}
        code = str(properties.get("adm4_pcode", "")).strip()
        municipality_code = str(properties.get("adm3_pcode", "")).strip()
        province_code = str(properties.get("adm2_pcode", "")).strip()
        province_name = str(properties.get("adm2_name", "")).strip()
        municipality_name = str(properties.get("adm3_name", "")).strip()
        barangay_name = str(properties.get("adm4_name", "")).strip()
        if not re.fullmatch(r"PH\d{10}", code):
            fail(f"Boundary feature {index}: invalid barangay code {code!r}.")
        if code in boundaries:
            fail(f"Boundary feature {index}: duplicate barangay code {code}.")
        if not re.fullmatch(r"PH\d{5}", province_code):
            fail(f"Boundary feature {index}: invalid province code {province_code!r}.")
        if not re.fullmatch(r"PH\d{7}", municipality_code):
            fail(f"Boundary feature {index}: invalid municipality code {municipality_code!r}.")
        if not province_name or not municipality_name or not barangay_name:
            fail(f"Boundary feature {index} ({code}): administrative names are required.")
        expected_province = PROVINCES.get(province_code)
        if expected_province != province_name:
            fail(
                f"Boundary feature {index} ({code}): unexpected province "
                f"{province_code} / {province_name}."
            )
        geometry = feature.get("geometry")
        if not geometry or geometry.get("type") != "MultiPolygon":
            fail(f"Boundary feature {index} ({code}): expected a MultiPolygon.")
        polygon = shape(geometry)
        if polygon.is_empty or not polygon.is_valid:
            fail(f"Boundary feature {index} ({code}): geometry is empty or invalid.")
        min_x, min_y, max_x, max_y = polygon.bounds
        if min_x < -180 or max_x > 180 or min_y < -90 or max_y > 90:
            fail(f"Boundary feature {index} ({code}): coordinates are not longitude/latitude.")

        provinces[province_code] = province_name
        municipalities[municipality_code] = (province_code, municipality_name)
        boundaries[code] = {
            "municipality_code": municipality_code,
            "name": barangay_name,
            "geometry": json.dumps(geometry, separators=(",", ":")),
        }

    if provinces != PROVINCES:
        fail(
            "Boundary province references do not match the six expected provinces: "
            f"{provinces!r}"
        )
    if not boundaries:
        fail("The boundary file contains no barangay features.")

    records = {}
    csv_codes = set()
    csv_provinces = {}
    row_count = 0
    import_totals = defaultdict(lambda: [0, Decimal(0), Decimal(0)])
    for filename in CSV_FILES:
        path = csv_dir / filename
        with path.open(encoding="utf-8-sig", newline="") as source:
            reader = csv.DictReader(source)
            required = {
                "ADM_PCODE_2", "Province", "ADM_PCODE_3", "Municipality",
                "ADM_PCODE_4", "Total_Area", "Total_No",
                *(column for _, farmers, area in CATEGORIES for column in (farmers, area)),
            }
            missing_columns = required - set(reader.fieldnames or [])
            if missing_columns:
                fail(f"{filename}: missing column(s): {', '.join(sorted(missing_columns))}")
            province_file_rows = 0
            for line, row in enumerate(reader, 2):
                row_count += 1
                province_file_rows += 1
                code = (row.get("ADM_PCODE_4") or "").strip()
                province_code = (row.get("ADM_PCODE_2") or "").strip()
                municipality_code = (row.get("ADM_PCODE_3") or "").strip()
                barangay_name = (row.get("Barangay") or row.get("barangay") or "").strip()
                province_name = (row.get("Province") or "").strip()
                municipality_name = (row.get("Municipality") or "").strip()
                if not re.fullmatch(r"PH\d{10}", code):
                    fail(f"{filename} row {line}: invalid barangay code {code!r}.")
                if code in csv_codes:
                    fail(f"{filename} row {line}: duplicate barangay code {code}.")
                csv_codes.add(code)
                boundary = boundaries.get(code)
                if boundary is None:
                    fail(f"{filename} row {line}: no boundary for barangay {code}.")
                if province_code not in PROVINCES or PROVINCES[province_code] != province_name:
                    fail(f"{filename} row {line} ({code}): province code/name mismatch.")
                if municipality_code not in municipalities:
                    fail(f"{filename} row {line} ({code}): municipality is missing from boundaries.")
                boundary_province, boundary_municipality = municipalities[municipality_code]
                if (
                    boundary_province != province_code
                    or boundary_municipality.casefold() != municipality_name.casefold()
                ):
                    fail(f"{filename} row {line} ({code}): municipality code/name mismatch.")
                if (
                    boundary["municipality_code"] != municipality_code
                    or boundary["name"].casefold() != barangay_name.casefold()
                ):
                    fail(f"{filename} row {line} ({code}): barangay code/name mismatch.")
                csv_provinces[province_code] = province_name
                category_area = Decimal(0)
                category_farmers = Decimal(0)
                row_records = []
                for stress_code, farmers_column, area_column in CATEGORIES:
                    farmers = decimal_value(row.get(farmers_column), filename, line, farmers_column)
                    area = decimal_value(row.get(area_column), filename, line, area_column)
                    category_area += area
                    category_farmers += farmers
                    area_ha = rounded(area, CENT)
                    farmer_count = rounded(farmers, TENTH)
                    if area_ha > 0 or farmer_count > 0:
                        key = (code, stress_code)
                        row_records.append((key, area_ha, farmer_count))
                        import_totals[stress_code][0] += 1
                        import_totals[stress_code][1] += area_ha
                        import_totals[stress_code][2] += farmer_count

                stated_area = decimal_value(row.get("Total_Area"), filename, line, "Total_Area")
                stated_farmers = decimal_value(row.get("Total_No"), filename, line, "Total_No")
                if abs(category_area - stated_area) > Decimal("0.011"):
                    fail(f"{filename} row {line} ({code}): category area does not match Total_Area.")
                if abs(category_farmers - stated_farmers) > Decimal("0.11"):
                    fail(f"{filename} row {line} ({code}): category farmers do not match Total_No.")
                for key, area_ha, farmer_count in row_records:
                    if key in records:
                        fail(f"{filename} row {line}: duplicate record {key[0]} / {key[1]}.")
                    records[key] = (area_ha, farmer_count)
            if province_file_rows == 0:
                fail(f"{filename}: no data rows.")

    if csv_provinces != PROVINCES:
        fail(f"CSV province references do not match the expected six provinces: {csv_provinces!r}")
    if not records:
        fail("The province CSV files contain no stress records.")

    return {
        "csv_dir": csv_dir,
        "geojson_path": geojson_path,
        "provinces": provinces,
        "municipalities": municipalities,
        "boundaries": boundaries,
        "csv_codes": csv_codes,
        "records": records,
        "row_count": row_count,
        "import_totals": import_totals,
    }


def json_totals(rows):
    return {
        code: {
            "record_count": len(values),
            "area_ha": float(sum((row[0] for row in values), Decimal(0))),
            "farmers": float(sum((row[1] for row in values), Decimal(0))),
        }
        for code, values in sorted(rows.items())
    }


def run_import(data, actor_id):
    import psycopg

    database_url = os.environ.get("DATABASE_URL")
    if not database_url:
        fail("DATABASE_URL is not set. Configure the Supabase Session Pooler URL privately.")

    with psycopg.connect(database_url) as connection:
        with connection.cursor() as cursor:
            if actor_id:
                cursor.execute(
                    "select role::text, approval::text from public.profiles where id = %s",
                    (actor_id,),
                )
                if cursor.fetchone() != ("Admin", "Approved"):
                    fail("The audit actor must be an approved Admin profile.")
            else:
                cursor.execute(
                    "select id from public.profiles "
                    "where role = 'Admin' and approval = 'Approved' order by id"
                )
                admins = cursor.fetchall()
                if len(admins) != 1:
                    fail(
                        "Could not identify one approved Admin for the audit log; "
                        "pass --actor-id with an approved Admin profile UUID."
                    )
                actor_id = admins[0][0]

            cursor.execute(
                "select id, snapshot_date, valid_on from public.datasets "
                "where name = %s for update",
                ("Baseline 2022/2023",),
            )
            datasets = cursor.fetchall()
            if len(datasets) != 1:
                fail(
                    "Expected exactly one Baseline 2022/2023 dataset row; "
                    f"found {len(datasets)}. No data was changed."
                )
            dataset_id, _, _ = datasets[0]

            cursor.execute(
                "select code from public.stress_types where code = any(%s)",
                ([category[0] for category in CATEGORIES],),
            )
            available_types = {row[0] for row in cursor.fetchall()}
            expected_types = {category[0] for category in CATEGORIES}
            if available_types != expected_types:
                fail("The database stress_types reference does not contain all seven required codes.")

            cursor.execute(
                "select barangay_pcode::text, stress_code, area_ha, farmers "
                "from public.stress_records where dataset_id = %s",
                (dataset_id,),
            )
            old_records = {
                (pcode.strip(), code): (Decimal(area), Decimal(farmers))
                for pcode, code, area, farmers in cursor.fetchall()
            }
            old_by_type = defaultdict(list)
            for (_, code), (area, farmers) in old_records.items():
                old_by_type[code].append((area, farmers))

            changes = []
            for key in sorted(old_records.keys() | data["records"].keys()):
                before = old_records.get(key)
                after = data["records"].get(key)
                if before == after:
                    continue
                changes.append({
                    "barangay_pcode": key[0],
                    "stress_code": key[1],
                    "before": None if before is None else {
                        "area_ha": float(before[0]),
                        "farmers": float(before[1]),
                    },
                    "after": None if after is None else {
                        "area_ha": float(after[0]),
                        "farmers": float(after[1]),
                    },
                })

            cursor.executemany(
                "insert into public.provinces (adm2_pcode, name) values (%s, %s) "
                "on conflict (adm2_pcode) do update set name = excluded.name",
                sorted(data["provinces"].items()),
            )
            cursor.executemany(
                "insert into public.municipalities (adm3_pcode, province_pcode, name) "
                "values (%s, %s, %s) on conflict (adm3_pcode) do update "
                "set province_pcode = excluded.province_pcode, name = excluded.name",
                [
                    (code, province_code, name)
                    for code, (province_code, name) in sorted(data["municipalities"].items())
                ],
            )
            cursor.executemany(
                "insert into public.barangays "
                "(adm4_pcode, municipality_pcode, name, geom) "
                "values (%s, %s, %s, "
                "extensions.st_multi(extensions.st_setsrid("
                "extensions.st_geomfromgeojson(%s::text), 4326))) "
                "on conflict (adm4_pcode) do update set "
                "municipality_pcode = excluded.municipality_pcode, "
                "name = excluded.name, geom = excluded.geom",
                [
                    (code, item["municipality_code"], item["name"], item["geometry"])
                    for code, item in sorted(data["boundaries"].items())
                ],
            )
            cursor.execute(
                "delete from public.stress_records where dataset_id = %s",
                (dataset_id,),
            )
            cursor.executemany(
                "insert into public.stress_records "
                "(barangay_pcode, stress_code, area_ha, farmers, dataset_id, status) "
                "values (%s, %s, %s, %s, %s, 'Published')",
                [
                    (pcode, code, values[0], values[1], dataset_id)
                    for (pcode, code), values in sorted(data["records"].items())
                ],
            )

            cursor.execute(
                "select stress_code, count(*)::bigint, sum(area_ha), sum(farmers) "
                "from public.stress_records where dataset_id = %s "
                "group by stress_code order by stress_code",
                (dataset_id,),
            )
            new_by_type = {
                code: {
                    "record_count": int(count),
                    "area_ha": float(area),
                    "farmers": float(farmers),
                }
                for code, count, area, farmers in cursor.fetchall()
            }
            cursor.execute(
                "select count(*) from public.barangays "
                "where adm4_pcode::text = any(%s) and geom is not null",
                (list(data["boundaries"]),),
            )
            boundary_count = int(cursor.fetchone()[0])
            if boundary_count != len(data["boundaries"]):
                fail("Post-import boundary count verification failed; transaction rolled back.")
            expected_by_type = {
                code: {
                    "record_count": totals[0],
                    "area_ha": float(totals[1]),
                    "farmers": float(totals[2]),
                }
                for code, totals in sorted(data["import_totals"].items())
            }
            if new_by_type != expected_by_type:
                fail("Post-import stress totals verification failed; transaction rolled back.")
            if sum(item["record_count"] for item in new_by_type.values()) != len(data["records"]):
                fail("Post-import record count verification failed; transaction rolled back.")

            detail = {
                "dataset_id": dataset_id,
                "actor_profile_id": str(actor_id),
                "source_files": list(CSV_FILES),
                "boundary_source_file": data["geojson_path"].name,
                "csv_rows": data["row_count"],
                "boundary_features_imported": len(data["boundaries"]),
                "database_barangays_with_geometry": boundary_count,
                "previous_record_count": len(old_records),
                "new_record_count": len(data["records"]),
                "previous_totals_by_stress": json_totals(old_by_type),
                "new_totals_by_stress": new_by_type,
                "changed_rows": changes,
            }
            cursor.execute(
                "insert into public.audit_log (actor_id, action, detail) "
                "values (%s, %s, %s)",
                (
                    actor_id,
                    "dataset_replaced",
                    json.dumps(detail, separators=(",", ":")),
                ),
            )
        connection.commit()
    return dataset_id, len(data["records"]), len(data["boundaries"]), len(changes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv-dir", default="data", help="Directory containing the six province CSV files.")
    parser.add_argument("--geojson", required=True, help="WGS84 barangay_wgs84.geojson file.")
    parser.add_argument("--apply", action="store_true", help="Write the replacement in one database transaction.")
    parser.add_argument(
        "--confirm-replace-baseline",
        action="store_true",
        help="Required with --apply because the existing baseline records are replaced.",
    )
    parser.add_argument(
        "--actor-id",
        help="UUID of the approved Admin recorded in audit_log; inferred if exactly one exists.",
    )
    args = parser.parse_args()

    try:
        data = validate_inputs(args.csv_dir, args.geojson)
        print(
            f"Validated {data['row_count']} CSV rows, {len(data['csv_codes'])} barangays, "
            f"{len(data['records'])} stress records, {len(data['boundaries'])} boundaries."
        )
        print(
            "Incoming rounded database totals: "
            f"{sum((v[0] for v in data['records'].values()), Decimal(0))} ha, "
            f"{sum((v[1] for v in data['records'].values()), Decimal(0))} farmers."
        )
        if not args.apply:
            print("Dry run complete. No database connection was opened and nothing was written.")
            return 0
        if not args.confirm_replace_baseline:
            fail("--confirm-replace-baseline is required with --apply.")
        dataset_id, record_count, boundary_count, changed_count = run_import(
            data, args.actor_id
        )
        print(
            f"Baseline dataset {dataset_id} replaced: {record_count} stress records, "
            f"{boundary_count} boundary features, {changed_count} changed records. "
            "The transaction and audit log were committed."
        )
        return 0
    except Exception as error:
        print(f"Import failed: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
