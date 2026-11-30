ARG NODE_VERSION=24-trixie-slim

# --- Build dependencies (including native modules) ---
FROM node:${NODE_VERSION} AS dependencies
WORKDIR /app
# Install build dependencies for mediasoup (glibc base so prebuilt usually works; still keep toolchain)
RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 build-essential python3-pip pkg-config libssl-dev git ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app/sfu-server
RUN corepack enable
RUN corepack prepare yarn@1.22.22 --activate
COPY sfu-server/package.json sfu-server/yarn.lock ./
RUN ONNXRUNTIME_NODE_INSTALL=skip yarn install --frozen-lockfile

FROM dependencies AS build
COPY types /app/types
COPY sfu-server/tsconfig.json ./
COPY sfu-server/src ./src
COPY speech-vocabulary.json /app/speech-vocabulary.json
RUN yarn build

FROM dependencies AS production-dependencies
RUN ONNXRUNTIME_NODE_INSTALL=skip yarn install --production --frozen-lockfile

# ONNX bundles binaries for every platform; retain only this image's target.
RUN node -e "\
  const fs = require('node:fs'); \
  const root = 'node_modules/onnxruntime-node/bin/napi-v6'; \
  fs.accessSync(root + '/' + process.platform + '/' + process.arch + '/onnxruntime_binding.node'); \
  for (const platform of fs.readdirSync(root)) \
    if (platform !== process.platform) fs.rmSync(root + '/' + platform, { recursive: true }); \
  for (const arch of fs.readdirSync(root + '/' + process.platform)) \
    if (arch !== process.arch) fs.rmSync(root + '/' + process.platform + '/' + arch, { recursive: true });"

# --- Runtime stage (minimal) ---
FROM node:${NODE_VERSION} AS runtime
WORKDIR /app/sfu-server
ENV NODE_ENV=production \
  PORT=3000

RUN apt-get update && apt-get install -y --no-install-recommends tini ca-certificates curl ffmpeg \
  && rm -rf /var/lib/apt/lists/*

# Persistent volumes mount over /data, so initialize its ownership in the image.
RUN mkdir -p /app/sfu-server/logs /data && chown node:node /app/sfu-server/logs /data

COPY --from=production-dependencies --chown=node:node /app/sfu-server/node_modules ./node_modules
COPY --chown=node:node sfu-server/package.json sfu-server/yarn.lock sfu-server/tsconfig.json ./
COPY --chown=node:node sfu-server/assets ./assets
COPY --chown=node:node types /app/types
COPY --chown=node:node speech-vocabulary.json /app/speech-vocabulary.json
COPY --chown=node:node sfu-server/src ./src
COPY --from=build --chown=node:node /app/sfu-server/dist ./dist

USER node

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=3s --retries=3 CMD curl -fsS http://127.0.0.1:3000/health || exit 1

ENTRYPOINT ["/usr/bin/tini","--"]
CMD ["node","dist/sfu-server/src/server.js"]
