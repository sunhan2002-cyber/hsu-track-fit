# 호스팅 업체와 무관한 이미지. /data에 재배포해도 남는 디스크를 붙여야 한다(인스턴스는 1개만).
# 기본은 화면까지 한 주소로 제공하는 이미지다. 화면을 따로 배포하면 `docker build --target server .`를 쓴다.
# 배포 형식은 제안이며 아직 승인되지 않았다.

# Node 버전은 frontend/.nvmrc와 맞춘다. frontend/가 없거나 빌드가 실패하면 이미지도 만들어지지 않는다.
FROM node:24-slim AS frontend
WORKDIR /frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend ./
# 만들다 만 실험 메뉴(/lab)는 배포본에 넣지 않는다.
RUN VITE_ENABLE_LAB=false npm run build

FROM python:3.12-slim AS server
WORKDIR /app
COPY requirements-pdf-engine.txt requirements-server.txt ./
RUN pip install --no-cache-dir -r requirements-server.txt
COPY config config
COPY data data
COPY domain domain
COPY fixtures/week-01/seed.json fixtures/week-01/seed.json
COPY trackfit_pdf trackfit_pdf
COPY trackfit_courses trackfit_courses
COPY server server
COPY tools/server/import_school_catalog.py tools/server/import_school_catalog.py
RUN useradd --create-home app && mkdir /data && chown app /data
USER app
ARG TRACKFIT_COMMIT_SHA=unknown
ENV TRACKFIT_COMMIT_SHA=$TRACKFIT_COMMIT_SHA TRACKFIT_DATA_DIR=/data TRACKFIT_COOKIE_SECURE=true TRACKFIT_PROGRAM_REFRESH=true PYTHONUNBUFFERED=1
VOLUME /data
EXPOSE 8000
CMD ["sh", "-c", "python -m server.seed && exec uvicorn server.app:app --host 0.0.0.0 --port ${PORT:-8000}"]

FROM server
COPY --from=frontend /frontend/dist frontend/dist
ENV TRACKFIT_FRONTEND_DIST=/app/frontend/dist
