-- 계획을 여러 안으로 두고 이름을 붙인다. 대표로 정한 것이 없으면 가장 최근에 고친 계획이 대표다.
ALTER TABLE roadmap_settings ADD COLUMN name TEXT;
ALTER TABLE roadmap_settings ADD COLUMN is_main INTEGER NOT NULL DEFAULT 0 CHECK (is_main IN (0, 1));
-- 상담 자료에 학생이 직접 적은 질문과, 앱이 만든 질문 가운데 뺀 것.
CREATE TABLE consultation_notes (
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  record_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, student_id),
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);
