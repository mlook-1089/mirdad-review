-- Existing databases with legacy parts. Apply as one transaction.
BEGIN;
SET LOCAL lock_timeout = '10s';
LOCK TABLE mirdad_students, mirdad_plans, mirdad_results IN SHARE ROW EXCLUSIVE MODE;
SELECT (SELECT count(*) FROM mirdad_students) AS students,(SELECT count(*) FROM mirdad_results) AS results,count(*) AS plans FROM mirdad_plans;
CREATE TABLE IF NOT EXISTS mirdad_classes (
 id text PRIMARY KEY, name text NOT NULL UNIQUE,
 created_at timestamptz NOT NULL DEFAULT now()
);
-- Idempotent column additions for existing installs.
ALTER TABLE mirdad_students ADD COLUMN IF NOT EXISTS class_id text REFERENCES mirdad_classes(id) ON DELETE SET NULL;
ALTER TABLE mirdad_students ADD COLUMN IF NOT EXISTS hizbs_memorized integer[];
ALTER TABLE mirdad_plans ADD COLUMN IF NOT EXISTS hizbs integer[] CHECK (cardinality(hizbs) BETWEEN 1 AND 60);
UPDATE mirdad_plans p SET hizbs=ARRAY(SELECT h FROM unnest(p.parts) AS j CROSS JOIN LATERAL (VALUES (2*j-1),(2*j)) AS u(h) ORDER BY h) WHERE hizbs IS NULL;
ALTER TABLE mirdad_plans ALTER COLUMN hizbs SET NOT NULL, ALTER COLUMN parts DROP NOT NULL;
UPDATE mirdad_students s SET hizbs_memorized=(SELECT p.hizbs FROM mirdad_plans p WHERE p.student=s.id ORDER BY p.start DESC LIMIT 1) WHERE hizbs_memorized IS NULL AND EXISTS (SELECT 1 FROM mirdad_plans p WHERE p.student=s.id);
SELECT count(*) AS plans, count(*) FILTER (WHERE cardinality(hizbs)=cardinality(parts)*2) AS converted FROM mirdad_plans;
SELECT (SELECT count(*) FROM mirdad_students) AS students,(SELECT count(*) FROM mirdad_results) AS results,count(*) AS plans FROM mirdad_plans;
SELECT count(*) AS mismatches FROM mirdad_plans p WHERE parts IS NOT NULL AND hizbs IS DISTINCT FROM ARRAY(SELECT h FROM unnest(p.parts) AS j CROSS JOIN LATERAL (VALUES (2*j-1),(2*j)) AS u(h) ORDER BY h);
DO $check$
BEGIN
  IF EXISTS (
    SELECT 1 FROM mirdad_plans p
    WHERE p.parts IS NOT NULL AND (
      cardinality(p.hizbs) <> cardinality(p.parts)*2 OR
      EXISTS (
        SELECT 1 FROM unnest(p.parts) AS j
        WHERE j IS NULL OR j NOT BETWEEN 1 AND 30 OR NOT (p.hizbs @> ARRAY[2*j-1,2*j])
      )
    )
  ) THEN
    RAISE EXCEPTION 'Invalid hizb conversion. Roll back all changes.';
  END IF;
END;
$check$;
COMMIT;
