-- 학생이 공개한 로드맵. record_json에는 공개한 내용만 있고, 누가 공개했는지는 응답에 싣지 않는다. 계획을 지우면 함께 내려간다.
CREATE TABLE shared_roadmaps (
  share_id TEXT PRIMARY KEY,
  roadmap_id TEXT NOT NULL UNIQUE REFERENCES roadmaps ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  published_at TEXT NOT NULL,
  record_json TEXT NOT NULL
);
-- 가입한 계정이 한 번이라도 연 공개 로드맵. 한 계정은 한 번만 센다.
CREATE TABLE shared_roadmap_uses (
  share_id TEXT NOT NULL REFERENCES shared_roadmaps ON DELETE CASCADE,
  owner_id TEXT NOT NULL,
  imported INTEGER NOT NULL DEFAULT 0 CHECK (imported IN (0, 1)),
  reported INTEGER NOT NULL DEFAULT 0 CHECK (reported IN (0, 1)),
  PRIMARY KEY (share_id, owner_id)
);
