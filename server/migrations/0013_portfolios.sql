-- 포트폴리오에 학생이 직접 쓴 소개와 경험. 이름과 연락처는 저장하지 않는다.
CREATE TABLE portfolios (
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, student_id),
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);
