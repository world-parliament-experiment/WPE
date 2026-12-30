# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:22-bookworm-slim
# Python is only needed for the scrapers (`npm run wpe -- scrape …`).
RUN apt-get update \
&& apt-get install -y --no-install-recommends python3 python3-requests python3-lxml python3-bs4 ca-certificates tini \
&& rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production PORT=3000 WPE_MIGRATIONS_DIR=/app/drizzle
COPY --from=build /app/build ./build
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/package.json ./
COPY drizzle ./drizzle
COPY scripts ./scripts
COPY src/lib ./src/lib
COPY python ./python
USER node
EXPOSE 3000
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "build"]
