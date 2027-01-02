-- 화면을 언제 얼마나 쓰는지. 가입한 계정을 하루에 화면마다 한 번만 센다. 누가 썼는지는 30일 뒤에 지우고, 사람을 알 수 없는 날짜별 수만 남긴다.
-- page가 빈 글자인 줄은 어느 화면이든 그날 쓴 사람이다.
CREATE TABLE usage_recent (
  day TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  page TEXT NOT NULL,
  PRIMARY KEY (day, owner_id, page)
);
CREATE TABLE usage_days (
  day TEXT NOT NULL,
  page TEXT NOT NULL,
  people INTEGER NOT NULL,
  PRIMARY KEY (day, page)
);
