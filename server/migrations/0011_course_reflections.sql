-- 학기를 마치고 남긴 과목 소감. 학기와 과목코드로 찾으므로 학교 자료를 다시 불러와도 남는다.
CREATE TABLE course_reflections (
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  version INTEGER NOT NULL,
  record_json TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, student_id),
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);
