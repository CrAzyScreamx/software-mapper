FROM node:24.24.0-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6 AS base
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY server/package.json server/
COPY web/package.json web/
COPY shared/package.json shared/

FROM base AS web
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile --filter web --filter shared
COPY tsconfig.base.json ./
COPY shared shared
COPY web web
RUN pnpm --filter web build

FROM base AS packages
# The search model runs on onnxruntime-node, which brings its program for every system. The one for browsers is
# never loaded: transformers has its own copy inside. Together they are 300 MB.
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --prod --frozen-lockfile --filter server \
    && rm -rf node_modules/.pnpm/onnxruntime-web@* \
              node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*/darwin \
              node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*/win32

FROM base AS claude
# Tested with this version. The server refuses versions below 2.1.299.
RUN npm install --global --allow-scripts=@anthropic-ai/claude-code --no-audit --no-fund @anthropic-ai/claude-code@2.1.358 \
    && cp -L "$(command -v claude)" /claude \
    && /claude --version

FROM node:24.24.0-trixie-slim@sha256:fc3d17e5f2086c620cceb5410af6a7b1e44e6e3079865fbd991101784c896fe6
# Debian removes old package versions, so a pinned one would break the build. The release is pinned by the image above.
# hadolint ignore=DL3008
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates git \
    && rm -rf /var/lib/apt/lists/* \
    && install -d -o node -g node /data
COPY --from=claude /claude /usr/local/bin/claude
COPY --from=packages /app /app
COPY --from=web /app/web/dist /app/web/dist
COPY server/drizzle /app/server/drizzle
COPY server/src /app/server/src
ENV NODE_ENV=production PORT=8787 DATA_DIR=/data
WORKDIR /app/server
USER 1000
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --start-interval=2s --retries=3 \
    CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "src/index.ts"]
