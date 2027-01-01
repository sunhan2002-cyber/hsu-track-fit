-- 저장본 이력. 저장할 때마다 그 내용을 통째로 남겨, 학생이 예전 계획을 보고 되돌릴 수 있게 한다.
CREATE TABLE roadmap_versions (
  roadmap_id TEXT NOT NULL REFERENCES roadmaps ON DELETE CASCADE,
  version INTEGER NOT NULL,
  saved_at TEXT NOT NULL,
  reason TEXT,
  record_json TEXT NOT NULL,
  PRIMARY KEY (roadmap_id, version)
);
-- 점검 조건처럼 계획의 내용이 아닌 값. 바꿔도 로드맵 version은 그대로다.
CREATE TABLE roadmap_settings (
  roadmap_id TEXT PRIMARY KEY REFERENCES roadmaps ON DELETE CASCADE,
  max_credits REAL
);
