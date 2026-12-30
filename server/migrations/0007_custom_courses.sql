-- 학생이 직접 적은 과목. 과목 자체는 courses에 두어 로드맵·학습자료의 참조 관계를 그대로 쓰고, 여기에는 누구의 과목인지만 적는다.
CREATE TABLE custom_courses (
  course_id TEXT PRIMARY KEY REFERENCES courses ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);
CREATE INDEX custom_courses_owner ON custom_courses (owner_id, student_id);
-- 같은 입력을 다시 물으면 AI를 부르지 않고 저장한 답을 쓴다. 입력 원문은 남기지 않고 hash만 남긴다.
CREATE TABLE ai_cache (
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  input_hash TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('running', 'ready', 'failed')),
  ledger_id TEXT NOT NULL,
  result_json TEXT,
  error_code TEXT,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, student_id, kind, input_hash),
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);
