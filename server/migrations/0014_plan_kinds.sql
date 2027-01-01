-- 계획에 학사제도(system)와 졸업 후 5년 계획(after)을 함께 적는다. CHECK는 고칠 수 없어 표를 새로 만들어 옮긴다.
CREATE TABLE roadmap_activities_new (
  activity_id TEXT PRIMARY KEY,
  roadmap_id TEXT NOT NULL REFERENCES roadmaps ON DELETE CASCADE,
  position INTEGER NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('program', 'external', 'system', 'after')),
  title TEXT NOT NULL,
  term TEXT NOT NULL,
  points INTEGER CHECK (points BETWEEN 1 AND 1000)
);
INSERT INTO roadmap_activities_new SELECT activity_id, roadmap_id, position, kind, title, term, points FROM roadmap_activities;
DROP TABLE roadmap_activities;
ALTER TABLE roadmap_activities_new RENAME TO roadmap_activities;
CREATE INDEX roadmap_activities_roadmap ON roadmap_activities (roadmap_id, position);
