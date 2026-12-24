# TLI as a standalone Next.js server. See deploy/README.md.
#
# Bun installs dependencies (bun.lock); Node runs `next build` and the standalone server, like
# the reports site. Prisma migrations are applied by scripts/docker-entrypoint.sh as the
# container starts, then server.js serves on 3000.

FROM node:22-bookworm-slim AS deps
COPY --from=oven/bun:1.3.5-debian /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock ./
COPY prisma ./prisma
COPY prisma.config.ts ./
# postinstall runs `prisma generate`; it needs a DATABASE_URL to load the config, not a database.
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build bun install --frozen-lockfile

FROM node:22-bookworm-slim AS builder
COPY --from=oven/bun:1.3.5-debian /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
ENV NEXT_OUTPUT=standalone \
    NEXT_TELEMETRY_DISABLED=1 \
    DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN bun run build

# Just the Prisma CLI (same version as package.json) to run `prisma migrate deploy` at start-up.
FROM node:22-bookworm-slim AS migrator
WORKDIR /migrate
COPY package.json /tmp/package.json
RUN PRISMA=$(node -p "require('/tmp/package.json').dependencies.prisma") && \
    DOTENV=$(node -p "require('/tmp/package.json').dependencies.dotenv") && \
    echo '{"private":true}' > package.json && \
    npm install --no-audit --no-fund --omit=dev "prisma@$PRISMA" "dotenv@$DOTENV"

FROM node:22-bookworm-slim AS runner
WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    CHECKPOINT_DISABLE=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    UPLOADS_DIR=/app/uploads

# The node image's unprivileged user (uid 1000).
COPY --from=builder --chown=node:node /app/.next/standalone ./
COPY --from=builder --chown=node:node /app/.next/static ./.next/static
COPY --from=builder --chown=node:node /app/public ./public
COPY --from=migrator --chown=node:node /migrate/node_modules ./migrate/node_modules
COPY --chown=node:node prisma/schema.prisma ./migrate/prisma/schema.prisma
COPY --chown=node:node prisma/migrations ./migrate/prisma/migrations
COPY --chown=node:node prisma.config.ts ./migrate/prisma.config.ts
COPY --chown=node:node scripts/docker-entrypoint.sh ./docker-entrypoint.sh
# Uploaded videos and downloads (src/lib/uploads.ts). deploy/compose.yml mounts the `uploads`
# volume here; a new, empty named volume takes this directory's owner, so node can write to it.
RUN mkdir -p /app/uploads && chown node:node /app/uploads

# npm isn't used at run time; leaving it out keeps its bundled packages out of the image.
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx

USER node
EXPOSE 3000

HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["sh", "./docker-entrypoint.sh"]
CMD ["node", "server.js"]
