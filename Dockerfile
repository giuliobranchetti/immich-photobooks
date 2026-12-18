FROM python:3.12-slim
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends fonts-dejavu-core && rm -rf /var/lib/apt/lists/*
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
RUN useradd --system --create-home studio && mkdir /data && chown studio:studio /data
COPY --chown=studio:studio app.py models.py render.py ./
COPY --chown=studio:studio static ./static
USER studio
ENV DATA_DIR=/data
EXPOSE 3000
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "3000"]
