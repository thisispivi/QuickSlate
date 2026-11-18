FROM node:24-alpine@sha256:a34ab6d7f6f4813f4d0c5469d74685604b962fbdbf5793a7bc7b4998ecb867c8 AS build
# Build from the repository root: the lockfile and pnpm-workspace.yaml live there.
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/quickslate/package.json apps/quickslate/
RUN corepack install && pnpm install --frozen-lockfile --filter quickslate
COPY apps/quickslate apps/quickslate
WORKDIR /app/apps/quickslate
RUN pnpm build && pnpm prune --prod --ignore-scripts

FROM postgres:18-alpine@sha256:10a5c69a83035ab5239f5620d708520e8b28f5aa1f2b20143e6024532edadfb5 AS runtime
RUN apk add --no-cache nodejs tar su-exec && addgroup -g 10001 quickslate && adduser -D -u 10001 -G quickslate quickslate
WORKDIR /app/apps/quickslate
COPY --from=build --chown=quickslate:quickslate /app/node_modules /app/node_modules
COPY --from=build --chown=quickslate:quickslate /app/apps/quickslate/node_modules ./node_modules
COPY --from=build --chown=quickslate:quickslate /app/apps/quickslate/dist ./dist
COPY --from=build --chown=quickslate:quickslate /app/apps/quickslate/package.json ./package.json
COPY --chown=quickslate:quickslate apps/quickslate/migrations ./migrations
COPY apps/quickslate/scripts/container-entrypoint.sh /usr/local/bin/quickslate-entrypoint
RUN chmod +x /usr/local/bin/quickslate-entrypoint
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
ENTRYPOINT ["quickslate-entrypoint"]
CMD ["node", "dist/server/src/server/main.js"]
