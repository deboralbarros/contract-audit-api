FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
COPY prisma.config.ts ./
RUN npm ci
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npx prisma generate && npx tsc -p tsconfig.build.json

# Runtime dependencies only (no Jest, ts-jest or type packages we declare as dev). Note @prisma/client itself pulls
# in `prisma` and `typescript`, so they remain. The client is already generated and compiled into dist, so install
# scripts (prisma generate) are not needed.
FROM node:22-bookworm-slim AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts

FROM node:22-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production

# One-shot job (compose "init"): needs the Prisma CLI to apply migrations, so it keeps the full node_modules.
# Runs as the unprivileged "node" user.
FROM base AS init
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json prisma.config.ts ./
COPY --chown=node:node prisma ./prisma
COPY --chown=node:node docker/init.sh ./docker/init.sh
USER node
CMD ["sh", "docker/init.sh"]

# The long-running API (last stage = default target): production dependencies only, unprivileged user.
FROM base AS api
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
USER node
EXPOSE 3002
CMD ["node", "dist/src/main.js"]
