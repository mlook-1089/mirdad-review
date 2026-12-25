-- Drawn plans. Adds one table and changes nothing that exists.
CREATE TABLE IF NOT EXISTS mirdad_drawings (
 plan text PRIMARY KEY REFERENCES mirdad_plans(id) ON DELETE CASCADE,
 data jsonb NOT NULL
);
