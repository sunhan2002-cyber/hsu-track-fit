-- 계획한 과목과 활동을 어디까지 했는지 학생이 남긴 표시. 계획안이 아니라 학생에게 붙어, 대표 계획을 바꾸거나 계획을 고쳐 저장해도 같은 학기의 같은 것이면 남는다.
CREATE TABLE plan_marks (
  owner_id TEXT NOT NULL,
  student_id TEXT NOT NULL,
  term TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('course', 'program', 'external', 'system')),
  subject TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('planned', 'applied', 'done')),
  updated_at TEXT NOT NULL,
  PRIMARY KEY (owner_id, student_id, term, kind, subject),
  FOREIGN KEY (owner_id, student_id) REFERENCES owner_profiles
);
