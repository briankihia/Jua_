FROM python:3.11-slim

WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

COPY . /app/byoc_agent

ENV PYTHONUNBUFFERED=1
ENV DOCS_DIR=/app/private_docs
ENV DATA_DIR=/app/data

VOLUME ["/app/private_docs", "/app/data"]

CMD ["python", "-m", "byoc_agent.agent"]
