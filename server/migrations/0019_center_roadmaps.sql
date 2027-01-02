-- 센터가 파일로 올린 로드맵(추천, 우수 졸업생, 취업한 졸업생)과 그것을 열거나 가져간 계정.
-- 앱의 계획에서 나온 것이 아니라서 학생이 공개한 로드맵(shared_roadmaps)과 표를 따로 둔다.
CREATE TABLE center_roadmaps (
    share_id TEXT PRIMARY KEY,
    owner_id TEXT NOT NULL,
    label TEXT NOT NULL,
    published_at TEXT NOT NULL,
    record_json TEXT NOT NULL
);

CREATE TABLE center_roadmap_uses (
    share_id TEXT NOT NULL REFERENCES center_roadmaps(share_id) ON DELETE CASCADE,
    owner_id TEXT NOT NULL,
    imported INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (share_id, owner_id)
);
