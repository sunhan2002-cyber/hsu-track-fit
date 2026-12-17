# 호스팅 업체와 무관한 서버 이미지. /data에 재배포해도 남는 디스크를 붙여야 한다(인스턴스는 1개만).
FROM python:3.12-slim
WORKDIR /app
COPY requirements-pdf-engine.txt requirements-server.txt ./
RUN pip install --no-cache-dir -r requirements-server.txt
COPY config config
COPY data data
COPY domain domain
COPY fixtures/week-01/seed.json fixtures/week-01/seed.json
COPY trackfit_pdf trackfit_pdf
COPY server server
RUN useradd --create-home app && mkdir /data && chown app /data
USER app
ARG TRACKFIT_COMMIT_SHA=unknown
ENV TRACKFIT_COMMIT_SHA=$TRACKFIT_COMMIT_SHA TRACKFIT_DATA_DIR=/data TRACKFIT_COOKIE_SECURE=true PYTHONUNBUFFERED=1
VOLUME /data
EXPOSE 8000
CMD ["sh", "-c", "python -m server.seed && exec uvicorn server.app:app --host 0.0.0.0 --port ${PORT:-8000}"]
