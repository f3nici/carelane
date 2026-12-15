# CareLane: one container, one process, SQLite under /app/data.
#
# The base is pinned by digest (Dependabot proposes new ones). Three stages:
# the frontend builds once on the build machine's own platform, the
# dependencies (with native modules) install for the target platform, and the
# runtime gets neither compiler nor build tools.
ARG NODE_IMAGE=node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

# ---- web: build the frontend (same output on every platform) ----
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS web
WORKDIR /app
# The workspace package manifest must be present before `npm ci` so npm can set
# up the `@carelane/core` workspace symlink; .npmrc skips onnxruntime-node's
# unused CUDA download.
COPY package.json package-lock.json .npmrc ./
COPY packages/core/package.json ./packages/core/package.json
# The frontend build needs no native addons, so skip their install scripts
# (better-sqlite3 would otherwise try to compile here, with no compiler).
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

# ---- deps: install dependencies for the target platform ----
FROM ${NODE_IMAGE} AS deps
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json .npmrc ./
COPY packages/core/package.json ./packages/core/package.json
RUN npm ci

# ---- runtime ----
FROM ${NODE_IMAGE}
ENV NODE_ENV=production
WORKDIR /app
LABEL org.opencontainers.image.title="CareLane" \
      org.opencontainers.image.source="https://github.com/f3nici/carelane" \
      org.opencontainers.image.licenses="PolyForm-Noncommercial-1.0.0"
# gosu lets the entrypoint fix ownership of bind-mounted volumes while running as
# root, then drop to the unprivileged `node` user for the application process.
RUN apt-get update && apt-get install -y --no-install-recommends gosu && rm -rf /var/lib/apt/lists/*
COPY --from=deps /app/node_modules ./node_modules
COPY --from=web /app/dist ./dist
COPY server ./server
# The @carelane/core workspace: node_modules/@carelane/core is a symlink into
# ./packages/core, so the package tree must be present in the runtime image too.
COPY packages ./packages
COPY package.json ./
# version.js is a single-source root module imported at runtime by server/swagger.js.
COPY version.js ./version.js
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
RUN mkdir -p /app/data /app/uploads \
  && chown -R node:node /app/data /app/uploads \
  && chmod +x /usr/local/bin/docker-entrypoint.sh
EXPOSE 3778
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD node -e "fetch('http://localhost:'+(process.env.PORT||3778)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# The entrypoint fixes volume ownership as root, then execs the app as `node`
# (the container is therefore unprivileged for all application work).
ENTRYPOINT ["docker-entrypoint.sh"]
CMD ["node", "server/index.js"]
