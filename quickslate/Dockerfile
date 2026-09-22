FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.8.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build && pnpm prune --prod --ignore-scripts

FROM postgres:18-alpine AS runtime
RUN apk add --no-cache nodejs tar su-exec && addgroup -g 10001 quickslate && adduser -D -u 10001 -G quickslate quickslate
WORKDIR /app
COPY --from=build --chown=quickslate:quickslate /app/node_modules ./node_modules
COPY --from=build --chown=quickslate:quickslate /app/dist ./dist
COPY --from=build --chown=quickslate:quickslate /app/package.json ./package.json
COPY --chown=quickslate:quickslate migrations ./migrations
COPY scripts/container-entrypoint.sh /usr/local/bin/quickslate-entrypoint
RUN chmod +x /usr/local/bin/quickslate-entrypoint
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
ENTRYPOINT ["quickslate-entrypoint"]
CMD ["node", "dist/server/src/server/main.js"]
