-- 학기별 과목 목록(W2-JG-01). catalog 하나 = 한 학기 목록 파일 하나. 행 원본은 record_json에 그대로 둔다.
CREATE TABLE catalogs (
  catalog_id TEXT PRIMARY KEY,
  term TEXT NOT NULL,
  version TEXT NOT NULL,
  source_status TEXT NOT NULL CHECK (source_status IN ('synthetic', 'verified', 'needs_review')),
  source_url TEXT,
  checked_on TEXT NOT NULL,
  loaded_at TEXT NOT NULL
);
-- listed = 0은 예전 목록에는 있었지만 최신 목록에서 빠진 분반이다. 개설 근거로 쓰지 않는다.
CREATE TABLE offerings (
  term TEXT NOT NULL,
  course_id TEXT NOT NULL REFERENCES courses,
  section TEXT NOT NULL,
  catalog_id TEXT NOT NULL REFERENCES catalogs,
  listed INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  PRIMARY KEY (term, course_id, section)
);
CREATE INDEX offerings_course ON offerings (course_id, term);

-- 서버가 확인한 학적 원장. 학생이 적은 이력을 인정할지 이 자료로만 정한다. 지금은 합성 학생 것만 있다.
CREATE TABLE academic_ledgers (
  student_id TEXT PRIMARY KEY REFERENCES students,
  record_json TEXT NOT NULL
);

-- 학생이 직접 적거나 CSV에서 골라 승인한 이력(W2-JG-02). 항상 전체를 한 번에 바꾼다.
CREATE TABLE histories (
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 1),
  record_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, student_id),
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);

-- 비교과·교외 활동 계획(W2-JG-03). 로드맵과 같은 version으로 저장한다.
CREATE TABLE roadmap_activities (
  activity_id TEXT PRIMARY KEY,
  roadmap_id TEXT NOT NULL REFERENCES roadmaps ON DELETE CASCADE,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('program', 'external')),
  title TEXT NOT NULL,
  term TEXT NOT NULL
);
CREATE INDEX roadmap_activities_roadmap ON roadmap_activities (roadmap_id, position);
