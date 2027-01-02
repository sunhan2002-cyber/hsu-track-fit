-- 계획한 과목을 수강신청하지 못했거나 취소한 것도 표시한다. CHECK는 고칠 수 없어 표를 새로 만들어 옮긴다.
CREATE TABLE plan_marks_new (
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  term TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('course', 'program', 'external', 'system')),
  subject TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('planned', 'applied', 'done') OR (kind = 'course' AND state IN ('failed', 'cancelled'))),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, student_id, term, kind, subject),
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);
INSERT INTO plan_marks_new SELECT owner_id, student_id, term, kind, subject, state, updated_at FROM plan_marks;
DROP TABLE plan_marks;
ALTER TABLE plan_marks_new RENAME TO plan_marks;
