# Depo kökünden derlenir: docker build -f apps/web/Dockerfile .
FROM node:26.15.1-alpine AS build
RUN npm install --global pnpm@9.15.9
WORKDIR /srv
ENV NEXT_TELEMETRY_DISABLED=1 NEXT_OUTPUT=standalone
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig*.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/web/package.json apps/web/
# Önbellek görüntüye girmez; sonraki derlemeler paketleri yeniden indirmez.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
  pnpm install --frozen-lockfile --store-dir /pnpm-store --filter @on-muhasebe/web...
COPY packages/shared packages/shared
COPY apps/web apps/web
RUN pnpm --filter @on-muhasebe/shared build && pnpm --filter @on-muhasebe/web build

FROM node:26.15.1-alpine AS runtime
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /srv
COPY --from=build /srv/apps/web/.next/standalone ./
COPY --from=build /srv/apps/web/.next/static apps/web/.next/static
COPY --from=build /srv/apps/web/public apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
