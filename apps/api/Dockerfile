# Depo kökünden derlenir: docker build -f apps/api/Dockerfile .
FROM node:26.15.1-alpine AS base
RUN npm install --global pnpm@9.15.9
WORKDIR /srv
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig*.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/

# `pnpm deploy` kilit dosyasını okumaz; denetlenmemiş sürüm gelmesin diye kilitli kurulur.
FROM base AS dependencies
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
  pnpm install --frozen-lockfile --prod --store-dir /pnpm-store --filter @on-muhasebe/api...

FROM base AS build
# Önbellek görüntüye girmez; sonraki derlemeler paketleri yeniden indirmez.
RUN --mount=type=cache,id=pnpm-store,target=/pnpm-store \
  pnpm install --frozen-lockfile --store-dir /pnpm-store --filter @on-muhasebe/api...
COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @on-muhasebe/shared build && pnpm --filter @on-muhasebe/api build

FROM node:26.15.1-alpine AS runtime
# Çalışırken paket yöneticisi gerekmez; saldırı yüzeyi küçülür.
RUN apk upgrade --no-cache \
  && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx
ENV NODE_ENV=production API_HOST=0.0.0.0 API_PORT=3001
WORKDIR /srv/apps/api
COPY --from=dependencies /srv /srv
COPY --from=build /srv/packages/shared/dist /srv/packages/shared/dist
COPY --from=build /srv/apps/api/dist dist
COPY --from=build /srv/apps/api/scripts scripts
COPY --from=build /srv/apps/api/drizzle drizzle
USER node
EXPOSE 3001
CMD ["node", "--enable-source-maps", "dist/main.js"]
