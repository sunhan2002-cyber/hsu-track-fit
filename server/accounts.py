"""Track fit local accounts; school passwords are never used. Stable owner across logins."""
import hashlib
import hmac
import json
import re
import secrets
import time
from . import db, sessions, profile_directory
from .config import CURRENT_TERM
from .errors import ApiError


def password_hash(password, salt=None):
    salt = salt or secrets.token_hex(16)
    value = hashlib.scrypt(password.encode(), salt=bytes.fromhex(salt), n=16384, r=8, p=1).hex()
    return f"scrypt${salt}${value}"


def limit(conn, key, maximum=20):
    bucket = hashlib.sha256(key.encode()).hexdigest()
    now = time.time()
    # Independently committed so failed login transactions cannot undo the counter.
    with db.transaction(conn):
        row = conn.execute("SELECT * FROM auth_limits WHERE bucket=?", (bucket,)).fetchone()
        if row and now - row['window_start'] < 900:
            if row['attempts'] >= maximum:
                raise ApiError(429, 'AUTH_RATE_LIMIT', '시도가 많습니다. 15분 뒤 다시 시도하세요.')
            conn.execute("UPDATE auth_limits SET attempts=attempts+1 WHERE bucket=?", (bucket,))
        else:
            conn.execute("INSERT INTO auth_limits VALUES (?,?,1) ON CONFLICT(bucket) DO UPDATE SET window_start=excluded.window_start,attempts=1", (bucket,now))
        conn.execute("DELETE FROM auth_limits WHERE window_start < ?", (now-86400,))


def profile(body, student_id, username):
    options=profile_directory.directory()
    if body.collegeId not in options['colleges']:
        raise ApiError(400,'INVALID_COLLEGE','목록에서 소속 단과대학을 선택하세요.')
    if any(re.fullmatch(r'[A-Za-z][0-9]{3}',name) for name in body.trackNames):
        raise ApiError(400,'TRACK_NAME_REQUIRED','트랙 코드 대신 트랙명을 입력하세요.')
    lookup={t['name']:t['code'] for t in options['tracks']}
    codes=[lookup.get(name) for name in body.trackNames]
    return {'studentId':student_id,'username':username,'cohortYear':body.cohortYear,
            'year':body.year,'term':CURRENT_TERM,'collegeId':body.collegeId,
            'trackNames':body.trackNames,'trackIds':[c for c in codes if c],
            'primaryTrackCode':codes[0] if codes else None,
            'secondaryTrackCode':codes[1] if len(codes)>1 else None,
            'trackMappingStatus':'not_selected' if not codes else 'mapped' if all(codes) else 'needs_review',
            'goal':None,'isSynthetic':False,'catalogMode':'school_reference',
            'programPath':'regular_dual' if len(codes)==2 else None,
            'profileSource':'self_reported','enrollmentStatus':'enrolled'}


def open_session(conn, owner, student_id, now):
    token=secrets.token_urlsafe(32)
    scope=sessions.Scope(owner,student_id,secrets.token_hex(16))
    # This app supports one active login per account. Rotate and revoke the old cookie.
    conn.execute('DELETE FROM sessions WHERE owner_id=?',(owner,))
    conn.execute('INSERT INTO sessions VALUES (?,?,?,?,?,?)',
                 (sessions._hash(token),owner,student_id,db.iso(now),db.iso(now+sessions.LIFETIME),scope.scope_id))
    return token,scope


def register(conn, body, now):
    username=body.username.strip().lower()
    if not re.fullmatch(r'[a-z0-9][a-z0-9_.-]{3,39}',username):
        raise ApiError(400,'INVALID_USERNAME','아이디는 영문·숫자로 시작하는 4~40자의 영문·숫자·밑줄·점·하이픈입니다.')
    hashed=password_hash(body.password)
    with db.transaction(conn):
        if conn.execute('SELECT 1 FROM accounts WHERE username=?',(username,)).fetchone():
            raise ApiError(409,'USERNAME_TAKEN','이미 사용 중인 아이디입니다.')
        owner,student_id=db.new_id(),'USR-'+secrets.token_hex(12)
        record=profile(body,student_id,username)
        conn.execute('INSERT INTO students VALUES (?,0,?)',(student_id,json.dumps(record,ensure_ascii=False)))
        conn.execute('INSERT INTO owner_profiles VALUES (?,?,?)',(owner,student_id,db.iso(now)))
        conn.execute('INSERT INTO accounts VALUES (?,?,?,?,?)',(username,hashed,owner,student_id,db.iso(now)))
        return open_session(conn,owner,student_id,now)


def login(conn, body, now):
    row=conn.execute('SELECT * FROM accounts WHERE username=?',(body.username.strip().lower(),)).fetchone()
    stored=row['password_hash'] if row else 'scrypt$'+('00'*16)+'$'+('00'*64)
    valid=hmac.compare_digest(password_hash(body.password,stored.split('$')[1]),stored)
    if not row or not valid:
        raise ApiError(401,'INVALID_CREDENTIALS','아이디 또는 비밀번호가 올바르지 않습니다.')
    with db.transaction(conn):
        return open_session(conn,row['owner_id'],row['student_id'],now)


def is_account(conn,scope):
    return conn.execute('SELECT 1 FROM accounts WHERE owner_id=?',(scope.owner_id,)).fetchone() is not None


def owns_profile(conn,scope):
    """학적을 혼자 쓰는지. 가입한 계정이거나, 시연마다 따로 만든 가상 학생이다. 나머지 가상 학생의 학적은 모든 시연이 함께 쓴다."""
    return is_account(conn,scope) or 'id' in (sessions.student(conn,scope.student_id).get('demo') or {})


def update_academics(conn, scope, body):
    """졸업 규칙을 고르는 값만 바꾼다. 모두 학생이 직접 고른 값이며 학교가 확인한 학적이 아니다."""
    sessions.expect_student(scope, body.studentId)
    if not owns_profile(conn, scope):
        raise ApiError(403, 'ACCOUNT_ONLY', '가입한 계정에서만 학적 정보를 고칠 수 있습니다.')
    with db.transaction(conn):
        record = {**sessions.student(conn, scope.student_id), **body.model_dump(exclude={'studentId'})}
        conn.execute('UPDATE students SET record_json=? WHERE student_id=?', (json.dumps(record, ensure_ascii=False), scope.student_id))
    return record
