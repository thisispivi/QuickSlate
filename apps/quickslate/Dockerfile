FROM node:26-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS dependencies
# Build from the repository root: the lockfile and pnpm-workspace.yaml live there.
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/quickslate/package.json apps/quickslate/
RUN npm install --global "$(node -p "require('./package.json').packageManager")"

FROM dependencies AS production
RUN pnpm install --prod --frozen-lockfile --ignore-scripts --filter quickslate

FROM dependencies AS build
RUN pnpm install --frozen-lockfile --filter quickslate
COPY apps/quickslate apps/quickslate
WORKDIR /app/apps/quickslate
ARG VITE_BUGSINK_DSN=
ARG SENTRY_PROJECT=
RUN --mount=type=secret,id=sentry_auth_token,required=false \
    token="$(cat /run/secrets/sentry_auth_token 2>/dev/null || true)"; \
    if [ -n "$token" ] && [ "$token" != "disabled" ]; then export SENTRY_AUTH_TOKEN="$token"; fi; \
    pnpm build

FROM postgres:19-alpine@sha256:6b82e2d3451fb17269ec8993e3aaad8e02f8d729c8c207a0a3cb83a3e938b6b8 AS runtime
RUN apk upgrade --no-cache && apk add --no-cache nodejs tar su-exec age && rm /usr/local/bin/gosu && addgroup -g 10001 quickslate && adduser -D -u 10001 -G quickslate quickslate
WORKDIR /app/apps/quickslate
COPY .node-version ./
COPY LICENSE ./
RUN test "$(node -p 'process.versions.node.split(".")[0]')" = "$(cat .node-version)"
COPY --from=production --chown=quickslate:quickslate /app/node_modules /app/node_modules
COPY --from=production --chown=quickslate:quickslate /app/apps/quickslate/node_modules ./node_modules
COPY --from=build --chown=quickslate:quickslate /app/apps/quickslate/dist ./dist
COPY --from=build --chown=quickslate:quickslate /app/apps/quickslate/package.json ./package.json
COPY --chown=quickslate:quickslate apps/quickslate/migrations ./migrations
COPY apps/quickslate/scripts/container-entrypoint.sh /usr/local/bin/quickslate-entrypoint
RUN test ! -d node_modules/react && chmod +x /usr/local/bin/quickslate-entrypoint
ENV NODE_ENV=production PORT=3000
EXPOSE 3000
ENTRYPOINT ["quickslate-entrypoint"]
CMD ["node", "dist/server/src/server/main.js"]
