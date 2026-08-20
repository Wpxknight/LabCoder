FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

COPY pyproject.toml /opt/labcoder-src/pyproject.toml
COPY pico /opt/labcoder-src/pico
RUN pip install --no-cache-dir \
    --index-url https://mirrors.aliyun.com/pypi/simple \
    --trusted-host mirrors.aliyun.com \
    /opt/labcoder-src pytest==8.4.1 \
    && rm -rf /opt/labcoder-src

COPY sandbox/runtime/run_demo.py /opt/labcoder/run_demo.py
RUN useradd --uid 10001 --create-home --shell /usr/sbin/nologin sandbox \
    && chmod 0555 /opt/labcoder/run_demo.py

USER 10001:10001
WORKDIR /tmp
ENTRYPOINT ["tail", "-f", "/dev/null"]
