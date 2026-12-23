# syntax=docker/dockerfile:1

FROM node:24.12.0-bookworm-slim@sha256:7326fb2dbdce998edd72140946851be64ef4a643e8715e138ca467e8e9d92c99 AS yarn-cache

ENV YARN_CACHE_FOLDER=/tmp/yarn-cache
ENV COREPACK_HOME=/var/cache/corepack

WORKDIR /warm

RUN corepack enable && corepack prepare yarn@1.22.22 --activate

COPY e2e/package.json e2e/yarn.lock e2e/
COPY suite/meet/sfu-server/package.json suite/meet/sfu-server/yarn.lock sfu/

RUN yarn config set yarn-offline-mirror /var/cache/yarn-mirror \
    && yarn --cwd e2e install --frozen-lockfile --ignore-scripts --non-interactive --production=false \
    && yarn --cwd sfu install --frozen-lockfile --ignore-scripts --non-interactive --production=false \
    && rm -rf e2e/node_modules sfu/node_modules /tmp/yarn-cache

FROM mariadb:10.6 AS mariadb

COPY .github/scripts/ci/bench-lib.sh /tmp/
RUN bash -c 'source /tmp/bench-lib.sh && unpack_mariadb /mariadb'

FROM ghcr.io/actions/actions-runner:2.338.2

USER root

ARG PYTHON_VERSION=3.14.7
ARG PYTHON_RELEASE=31064857500
ARG PYTHON_SHA256=76d5ddab6d2dd89a39c06220f6efeda486a48ed481eae97bfc596c74ac3623db
ARG FRAPPE_BENCH_VERSION=5.31.0

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        build-essential \
        ca-certificates \
        cron \
        curl \
        docker-compose-v2 \
        fonts-liberation \
        git \
        gnupg \
        jq \
        libcairo2-dev \
        libffi-dev \
        libgbm1 \
        libjpeg-dev \
        libmariadb-dev \
        libnss3 \
        libpango1.0-dev \
        libssl-dev \
        libxss1 \
        mariadb-client \
        pkg-config \
        redis-tools \
        sudo \
        unzip \
        xvfb \
        zip \
        zstd \
    && curl -fsSL https://dl.google.com/linux/linux_signing_key.pub \
        | gpg --dearmor -o /usr/share/keyrings/google-chrome.gpg \
    && printf '%s\n' \
        'deb [arch=amd64 signed-by=/usr/share/keyrings/google-chrome.gpg] https://dl.google.com/linux/chrome/deb/ stable main' \
        > /etc/apt/sources.list.d/google-chrome.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends google-chrome-stable \
    && rm -rf /var/lib/apt/lists/*

ENV RUNNER_TOOL_CACHE=/opt/hostedtoolcache
ENV PYTHON_ROOT=/opt/hostedtoolcache/Python/${PYTHON_VERSION}/x64
ENV NODE_ROOT=/opt/hostedtoolcache/node/24.12.0/x64
ENV PATH="/opt/hostedtoolcache/Python/${PYTHON_VERSION}/x64/bin:/opt/hostedtoolcache/node/24.12.0/x64/bin:${PATH}"
ENV YARN_CACHE_FOLDER=/var/cache/yarn
ENV COREPACK_HOME=/var/cache/corepack
ENV UV_CACHE_DIR=/var/cache/uv
ENV PLAYWRIGHT_BROWSERS_PATH=/home/runner/pilot/.ci/browsers

COPY --from=yarn-cache /usr/local/ /opt/hostedtoolcache/node/24.12.0/x64/
COPY --from=yarn-cache --chown=runner:runner /var/cache/corepack/ /var/cache/corepack/

RUN touch /opt/hostedtoolcache/node/24.12.0/x64.complete

RUN mkdir -p /tmp/python-toolcache \
    && curl -fsSL \
        "https://github.com/actions/python-versions/releases/download/${PYTHON_VERSION}-${PYTHON_RELEASE}/python-${PYTHON_VERSION}-linux-24.04-x64.tar.gz" \
        -o /tmp/python-toolcache/python.tar.gz \
    && echo "${PYTHON_SHA256}  /tmp/python-toolcache/python.tar.gz" | sha256sum -c - \
    && mkdir -p "$PYTHON_ROOT" \
    && tar -xzf /tmp/python-toolcache/python.tar.gz -C "$PYTHON_ROOT" \
    && rm "$PYTHON_ROOT/setup.sh" \
    && ln -s ./bin/python3.14 "$PYTHON_ROOT/python" \
    && ln -s python3.14 "$PYTHON_ROOT/bin/python" \
    && ln -s python3.14 "$PYTHON_ROOT/bin/python314" \
    && ln -s pip3 "$PYTHON_ROOT/bin/pip" \
    && touch "$RUNNER_TOOL_CACHE/Python/${PYTHON_VERSION}/x64.complete" \
    && rm -rf /tmp/python-toolcache \
    && chown -R runner:runner "$RUNNER_TOOL_CACHE"

COPY --from=yarn-cache --chown=runner:runner /var/cache/yarn-mirror/ /var/cache/yarn-mirror/
COPY --chown=runner:runner pyproject.toml /tmp/suite-cache/pyproject.toml

RUN mkdir -p /var/cache/yarn "$UV_CACHE_DIR" \
    && printf '%s\n' 'yarn-offline-mirror "/var/cache/yarn-mirror"' > /home/runner/.yarnrc \
    && chown -R runner:runner /var/cache/yarn "$UV_CACHE_DIR" /home/runner/.yarnrc

RUN "$PYTHON_ROOT/bin/python" -m pip install "frappe-bench==$FRAPPE_BENCH_VERSION"

USER runner

ARG PILOT_VERSION=v1.0.0-rc.5
RUN curl -fsSL https://raw.githubusercontent.com/frappe/pilot/develop/install.sh \
    | sh -s -- --ci --version "$PILOT_VERSION"
ENV PATH="/home/runner/pilot/bin:/home/runner/.local/bin:${PATH}"
RUN pilot --version

RUN pilot new frappe-bench --frappe-branch develop --database sqlite \
    && pilot -b frappe-bench set-bench-config admin_allow_site_to_pilot_communication false \
    && pilot -b frappe-bench set-bench-config watch_apps_js false \
    && pilot -b frappe-bench set-bench-config lite_mode_enabled false \
    && pilot -b frappe-bench set-bench-config reload_python false \
    && pilot -b frappe-bench init \
    && pilot -b frappe-bench set-bench-config db_type mariadb \
    && pilot -b frappe-bench set-bench-config mariadb_existing true \
    && pilot -b frappe-bench set-bench-config mariadb_host 127.0.0.1 \
    && pilot -b frappe-bench set-bench-config mariadb_port 3306 \
    && pilot -b frappe-bench set-bench-config mariadb_admin_user root \
    && pilot -b frappe-bench set-bench-config mariadb_password root \
    && jq 'del(.db_type) + {db_host: "127.0.0.1", db_port: 3306}' \
        /home/runner/pilot/benches/frappe-bench/sites/common_site_config.json > /tmp/csc.json \
    && mv /tmp/csc.json /home/runner/pilot/benches/frappe-bench/sites/common_site_config.json \
    && uv pip compile --quiet /tmp/suite-cache/pyproject.toml -o /tmp/suite-cache/requirements.txt \
    && grep -v '^-e ' /tmp/suite-cache/requirements.txt > /tmp/suite-cache/dependencies.txt \
    && uv pip install --quiet --python /home/runner/pilot/benches/frappe-bench/env/bin/python -r /tmp/suite-cache/dependencies.txt \
    && uv cache prune --ci \
    && rm -rf /tmp/suite-cache /var/cache/yarn/* /home/runner/.cache/puccinialin /home/runner/pilot/benches/frappe-bench/logs/*

COPY --from=mariadb --chown=runner:runner /mariadb/ /home/runner/pilot/.ci/mariadb/
COPY --chown=runner:runner e2e/package.json e2e/yarn.lock /home/runner/pilot/.ci/e2e/
RUN cd /home/runner/pilot/.ci/e2e \
    && yarn install --frozen-lockfile --non-interactive \
    && yarn -s playwright install chromium --only-shell \
    && yarn -s playwright install --with-deps firefox \
    && sudo rm -rf /var/lib/apt/lists/* /var/cache/yarn/*

COPY --chown=runner:runner package.json pnpm-lock.yaml pnpm-workspace.yaml /tmp/pnpm/
RUN cd /tmp/pnpm \
    && npm install --global --force --silent "pnpm@$(jq -r .devEngines.packageManager.version package.json)" \
    && pnpm config set --global store-dir /home/runner/.pnpm-store \
    && pnpm fetch \
    && rm -rf /tmp/pnpm
