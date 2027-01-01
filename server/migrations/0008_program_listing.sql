-- 학교 비교과 공고의 공개 목록. 하루에 한 번 새로 읽은 것 하나만 둔다. 비어 있으면 저장소에 담긴 목록을 쓴다.
CREATE TABLE program_listing (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  checked_on TEXT NOT NULL,
  programs_json TEXT NOT NULL
);
