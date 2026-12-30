CREATE TABLE eclass_snapshots (
 owner_id TEXT NOT NULL,
 student_id TEXT NOT NULL,
 record_json TEXT NOT NULL,
 checked_at TEXT NOT NULL,
 PRIMARY KEY(owner_id, student_id),
 FOREIGN KEY(owner_id,student_id) REFERENCES owner_profiles
);
