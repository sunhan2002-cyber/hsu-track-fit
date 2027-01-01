-- 계획한 비교과로 받을 예정 포인트. 공고에 적힌 값이거나 학생이 적은 값이고, 학교가 인정한 포인트가 아니다. 모르면 NULL이다.
ALTER TABLE roadmap_activities ADD COLUMN points INTEGER CHECK (points BETWEEN 1 AND 1000);
-- 예전에 읽어 둔 공고 목록에는 포인트가 없다. 오래된 것으로 표시해 다음에 시작할 때 새로 읽게 한다.
UPDATE program_listing SET checked_on = '2000-01-01';
