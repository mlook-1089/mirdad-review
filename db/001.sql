CREATE TABLE IF NOT EXISTS mirdad_students (
 id text PRIMARY KEY, name text NOT NULL, secret text UNIQUE NOT NULL,
 version integer NOT NULL, revision integer NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS mirdad_plans (
 id text PRIMARY KEY, student text NOT NULL REFERENCES mirdad_students(id),
 start date NOT NULL, parts integer[] NOT NULL CHECK (cardinality(parts) BETWEEN 1 AND 30),
 days integer[] NOT NULL CHECK (cardinality(days) BETWEEN 1 AND 7),
 count integer NOT NULL CHECK (count BETWEEN 1 AND 30), UNIQUE(student,start)
);
CREATE TABLE IF NOT EXISTS mirdad_results (
 student text NOT NULL REFERENCES mirdad_students(id), day date NOT NULL,
 page integer NOT NULL CHECK(page BETWEEN 1 AND 604),
 status text NOT NULL CHECK(status IN ('complete','incomplete','wrong','unverified')),
 pct integer NOT NULL CHECK(pct BETWEEN 0 AND 100), at bigint NOT NULL,
 PRIMARY KEY(student,day,page)
);
CREATE TABLE IF NOT EXISTS mirdad_attempts (bucket text PRIMARY KEY, started timestamptz NOT NULL, attempts integer NOT NULL);
