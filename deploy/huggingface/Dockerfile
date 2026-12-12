# Hugging Face Space (Docker SDK) for the BizIntel AI backend.
# The Space only needs this file and README.md: the code is cloned from the public GitHub repo.
# To pick up new commits, use "Factory rebuild" in the Space settings.
FROM python:3.11-slim

RUN apt-get update \
    && apt-get install -y --no-install-recommends git \
    && rm -rf /var/lib/apt/lists/*

# Spaces run containers as user 1000.
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1

WORKDIR /home/user
ARG REPO_URL=https://github.com/AreebAbdulGhani76/BizIntel-AI.git
ARG REPO_BRANCH=main
RUN git clone --depth 1 --branch ${REPO_BRANCH} ${REPO_URL} app

WORKDIR /home/user/app/backend
RUN pip install --no-cache-dir --user -r requirements.txt

EXPOSE 7860
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "7860"]
