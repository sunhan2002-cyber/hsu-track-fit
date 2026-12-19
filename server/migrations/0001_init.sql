-- 학사 자료: 선한 도메인이 정의한 원본 행을 record_json에 그대로 두고, 참조 관계만 열로 꺼낸다.
CREATE TABLE students (
  student_id TEXT PRIMARY KEY,
  is_synthetic INTEGER NOT NULL,
  record_json TEXT NOT NULL
);
CREATE TABLE courses (
  course_id TEXT PRIMARY KEY,
  record_json TEXT NOT NULL
);
CREATE TABLE rules (
  rule_id TEXT PRIMARY KEY,
  course_id TEXT REFERENCES courses,
  record_json TEXT NOT NULL
);
CREATE TABLE calendar (
  action_id TEXT PRIMARY KEY,
  course_id TEXT REFERENCES courses,
  record_json TEXT NOT NULL
);

-- owner_id = 세션 소유자, student_id = 가상 학적 프로필(ADR-001). 아래 모든 자료는 이 쌍에 속한다.
CREATE TABLE owner_profiles (
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL REFERENCES students,
  created_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, student_id)
);
CREATE TABLE sessions (
  token_hash TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL UNIQUE,
  student_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);

-- owner_id가 NULL인 로드맵은 seed 원본(템플릿)이며 API로 조회·수정되지 않는다.
CREATE TABLE roadmaps (
  roadmap_id TEXT PRIMARY KEY,
  owner_id TEXT,
  student_id TEXT NOT NULL REFERENCES students,
  version INTEGER NOT NULL CHECK (version >= 1),
  source_roadmap_id TEXT REFERENCES roadmaps,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);
CREATE INDEX roadmaps_owner ON roadmaps (owner_id, student_id);
CREATE TABLE roadmap_items (
  item_id TEXT PRIMARY KEY,
  roadmap_id TEXT NOT NULL REFERENCES roadmaps ON DELETE CASCADE,
  position INTEGER NOT NULL,
  course_id TEXT NOT NULL REFERENCES courses,
  term TEXT NOT NULL,
  kind TEXT NOT NULL,
  status TEXT NOT NULL,
  recognition_status TEXT NOT NULL DEFAULT 'needs_review'
);
CREATE INDEX roadmap_items_roadmap ON roadmap_items (roadmap_id, position);
-- 비교과 포인트. 승인 값은 서버 자료만 믿는다. 입력·증빙 API는 2주차 범위다.
CREATE TABLE point_records (
  record_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  points REAL NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('approved', 'planned', 'rejected', 'needs_review')),
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);

CREATE TABLE documents (
  document_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  course_id TEXT NOT NULL REFERENCES courses,
  filename TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  has_file INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('uploaded', 'extracting', 'ready', 'failed')),
  failure_code TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);
CREATE INDEX documents_owner ON documents (owner_id, student_id);
CREATE TABLE document_pages (
  document_id TEXT NOT NULL REFERENCES documents ON DELETE CASCADE,
  page_number INTEGER NOT NULL,
  text TEXT NOT NULL,
  PRIMARY KEY (document_id, page_number)
);

CREATE TABLE jobs (
  job_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  document_id TEXT NOT NULL REFERENCES documents ON DELETE CASCADE,
  stage TEXT NOT NULL CHECK (stage IN ('extract', 'generate')),
  status TEXT NOT NULL CHECK (status IN ('queued', 'running', 'succeeded', 'failed')),
  error_code TEXT,
  page_numbers_json TEXT,
  dedupe_key TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);
CREATE INDEX jobs_queue ON jobs (status, stage, created_at);
-- 세션별 진행 중 추출 1개, 같은 생성 요청의 진행 작업 1개를 DB가 보장한다.
CREATE UNIQUE INDEX jobs_one_extraction ON jobs (owner_id)
  WHERE stage = 'extract' AND status IN ('queued', 'running');
CREATE UNIQUE INDEX jobs_one_generation ON jobs (dedupe_key)
  WHERE stage = 'generate' AND status IN ('queued', 'running');

CREATE TABLE quests (
  quest_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  course_id TEXT NOT NULL REFERENCES courses,
  document_id TEXT NOT NULL REFERENCES documents ON DELETE CASCADE,
  job_id TEXT NOT NULL REFERENCES jobs ON DELETE CASCADE,
  objective_id TEXT NOT NULL,
  current_version INTEGER NOT NULL,
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles,
  FOREIGN KEY (quest_id, current_version) REFERENCES quest_versions (quest_id, version)
    DEFERRABLE INITIALLY DEFERRED
);
CREATE INDEX quests_owner ON quests (owner_id, student_id, course_id);
-- 내용이 바뀌면 새 version 행을 만든다. 기존 행에서 바뀌는 열은 status·approved_at뿐이다.
CREATE TABLE quest_versions (
  quest_id TEXT NOT NULL REFERENCES quests ON DELETE CASCADE,
  version INTEGER NOT NULL CHECK (version >= 1),
  objective TEXT NOT NULL,
  prompt TEXT NOT NULL,
  options_json TEXT NOT NULL,
  correct_option_id TEXT NOT NULL,
  explanation TEXT NOT NULL,
  sources_json TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft', 'approved')),
  created_at TEXT NOT NULL,
  approved_at TEXT,
  PRIMARY KEY (quest_id, version)
);
CREATE TRIGGER quest_versions_immutable
BEFORE UPDATE OF objective, prompt, options_json, correct_option_id, explanation, sources_json ON quest_versions
BEGIN SELECT RAISE(ABORT, 'quest version content is immutable'); END;

CREATE TABLE attempts (
  attempt_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  quest_id TEXT NOT NULL,
  quest_version INTEGER NOT NULL,
  selected_option_id TEXT NOT NULL,
  is_correct INTEGER NOT NULL,
  client_request_id TEXT NOT NULL,
  submitted_at TEXT NOT NULL,
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles,
  FOREIGN KEY (quest_id, quest_version) REFERENCES quest_versions (quest_id, version) ON DELETE CASCADE,
  UNIQUE (owner_id, client_request_id)
);

-- OpenAI 비용 원장. 문서를 지워도 남아야 하므로 jobs를 외래키로 참조하지 않는다.
-- 금액은 정수 nano-USD. reserved=예약, settled=실비용 정산, released=호출 전 취소,
-- retained=결과를 몰라 예약금 유지, review=응답은 왔지만 비용·모델이 정책과 달라 새 호출을 막음.
CREATE TABLE ai_ledger (
  job_id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  kst_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('reserved', 'settled', 'released', 'retained', 'review')),
  charged_nano INTEGER NOT NULL CHECK (charged_nano >= 0),
  input_tokens INTEGER,
  output_tokens INTEGER,
  request_id TEXT,
  model TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX ai_ledger_date ON ai_ledger (kst_date);
