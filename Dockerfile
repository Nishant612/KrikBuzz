FROM node:24-bookworm-slim AS deps
WORKDIR /srv
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/* && npm install -g pnpm@11.25.0
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN pnpm install --frozen-lockfile
FROM deps AS compile
COPY . .
RUN pnpm build
FROM compile AS backend
ENV NODE_ENV=production
USER node
CMD ["node","apps/api/dist/server.js"]
FROM caddy:2-alpine AS edge
COPY Caddyfile /etc/caddy/Caddyfile
COPY --from=compile /srv/apps/web/dist /srv/site


# Default single-service image for Render. Compose selects edge/backend explicitly.
FROM backend AS hosted
EXPOSE 10000
CMD ["node","apps/api/dist/hosted.js"]
