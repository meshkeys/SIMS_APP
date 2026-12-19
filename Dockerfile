# SIMS production image: the API and the web app, served from one address.
#
#   docker build -t sims .
#   docker run -p 3000:3000 --env-file prod.env sims
#
# On start it prepares the database and applies migrations, then serves
# (apps/server/scripts/deploy/start.mjs). Deployment guide: docs, chapter 24.

# ---- Build: install everything, compile contracts, API and web app ----
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY . .
# Install scripts are skipped (esbuild's can race inside Docker), then only
# the ones needed run: Prisma's engines (for migrations) and its client.
# Generating reads no database; the address is only a placeholder.
RUN npm ci --ignore-scripts --no-audit --no-fund \
 && npm rebuild @prisma/engines prisma \
 && DATABASE_ADMIN_URL=postgresql://build@localhost/build npm run db:generate -w @sims/server
RUN npm run build
# Keep only what runs: no dev tools, no sources.
RUN npm prune --omit=dev --ignore-scripts --no-audit --no-fund \
 && rm -rf apps/client/src apps/client/node_modules apps/server/src apps/server/test docs scripts

# ---- Runtime ----
FROM node:24-bookworm-slim
# Chromium prints PDF board packs; the fonts cover common scripts and emoji.
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium fonts-liberation fonts-noto-core fonts-noto-color-emoji ca-certificates \
 && rm -rf /var/lib/apt/lists/*

ENV NODE_ENV=production \
    PORT=3000 \
    WEB_DIST_DIR=/app/apps/client/dist \
    CHROME_PATH=/usr/bin/chromium \
    CHROME_NO_SANDBOX=true \
    STORAGE_LOCAL_DIR=/data/storage

WORKDIR /app
COPY --from=build --chown=node:node /app /app
# Local file storage. On Render, attach a disk at /data to keep files
# across deploys (or use STORAGE_DRIVER=s3).
RUN mkdir -p /data/storage && chown -R node:node /data

USER node
WORKDIR /app/apps/server
EXPOSE 3000
CMD ["node", "scripts/deploy/start.mjs"]
