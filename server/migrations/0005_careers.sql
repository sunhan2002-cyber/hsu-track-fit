CREATE TABLE career_cache (
 owner_id TEXT NOT NULL,
 student_id TEXT NOT NULL,
 input_hash TEXT NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('running','ready','failed')),
 ledger_id TEXT NOT NULL,
 result_json TEXT,
 error_code TEXT,
 updated_at TEXT NOT NULL,
 PRIMARY KEY(owner_id, student_id, input_hash),
 FOREIGN KEY(owner_id,student_id) REFERENCES owner_profiles
);
