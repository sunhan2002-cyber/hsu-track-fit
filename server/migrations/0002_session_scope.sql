-- 화면이 "같은 세션으로 돌아왔는지" 비교하는 표식. 비밀이 아니고 인증에 쓰지 않는다(ADR-002 C03).
ALTER TABLE sessions ADD COLUMN scope_id TEXT;
UPDATE sessions SET scope_id = lower(hex(randomblob(16)));
