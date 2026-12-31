FROM python:3.13-alpine
RUN apk add --no-cache iputils-ping
WORKDIR /app
COPY *.py ./
COPY web ./web
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
CMD ["python", "server.py"]
