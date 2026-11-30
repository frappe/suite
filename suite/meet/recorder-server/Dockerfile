ARG NODE_VERSION=24-bookworm-slim

FROM node:${NODE_VERSION} AS frontend
WORKDIR /repo
RUN corepack enable pnpm
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY frontend/packages/collab-client/package.json ./frontend/packages/collab-client/
COPY frontend/packages/collab-prosemirror/package.json ./frontend/packages/collab-prosemirror/
RUN pnpm install --frozen-lockfile
COPY vite.recorder.config.ts postcss.config.js tailwind.config.js tsconfig*.json ./
COPY frontend ./frontend
COPY suite/meet/types ./suite/meet/types
RUN pnpm build:recorder

FROM node:${NODE_VERSION} AS server-dependencies
WORKDIR /repo/suite/meet/recorder-server
RUN corepack enable && corepack prepare yarn@1.22.22 --activate
COPY suite/meet/recorder-server/package.json suite/meet/recorder-server/yarn.lock ./
RUN yarn install --frozen-lockfile

FROM server-dependencies AS server
COPY suite/meet/recorder-server/tsconfig.json ./
COPY suite/meet/recorder-server/src ./src
RUN yarn build

FROM server-dependencies AS production-dependencies
RUN yarn install --frozen-lockfile --production --ignore-scripts --prefer-offline

FROM production-dependencies AS integration-dependencies
RUN yarn install --frozen-lockfile --production=false --ignore-scripts --prefer-offline

FROM node:${NODE_VERSION} AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium ffmpeg xvfb x11-utils pulseaudio pulseaudio-utils tini ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app/recorder-server
ENV NODE_ENV=production \
    PORT=3010 \
    CHROMIUM_EXECUTABLE=/usr/bin/chromium \
    RECORDER_RENDERER_ASSET_DIR=/app/renderer \
    RECORDER_LEDGER_PATH=/data/jobs.json \
    RECORDER_DATA_ROOT=/data/captures \
    RECORDER_SEGMENT_SECONDS=30
RUN mkdir -p /app/renderer /data && chown node:node /app /app/recorder-server /app/renderer /data
VOLUME ["/data"]
USER node
EXPOSE 3010
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD curl -fsS http://127.0.0.1:3010/ready || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "dist/server.js"]

FROM runtime AS integration
ENV NODE_ENV=integration
COPY --from=integration-dependencies --chown=node:node /repo/suite/meet/recorder-server/node_modules ./node_modules
COPY --chown=node:node suite/meet/recorder-server/package.json suite/meet/recorder-server/yarn.lock ./
COPY --from=server --chown=node:node /repo/suite/meet/recorder-server/dist ./dist
COPY --from=frontend --chown=node:node /repo/frontend/dist-recorder /app/renderer
CMD ["node", "dist/integration/CaptureWorker.integration.js"]

FROM runtime AS production
COPY --from=production-dependencies --chown=node:node /repo/suite/meet/recorder-server/node_modules ./node_modules
COPY --chown=node:node suite/meet/recorder-server/package.json ./package.json
COPY --from=server --chown=node:node /repo/suite/meet/recorder-server/dist ./dist
COPY --from=frontend --chown=node:node /repo/frontend/dist-recorder /app/renderer
