# Public demo image. Every visitor gets an isolated, encrypted ledger that is deleted after an hour.
# (To use Ledger yourself, run it locally instead: see README.)
FROM node:24-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1
# npm compiles better-sqlite3-multiple-ciphers with node-gyp, which needs Python and a C++ compiler.
RUN apt-get update && apt-get install -y --no-install-recommends python3 make g++ && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 LEDGER_MODE=demo LEDGER_DATA_DIR=/tmp/ledger
COPY --from=build /app/package.json /app/next.config.mjs ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
# Not root, and the app folder isn't writable: visitor ledgers go to /tmp only.
USER node
EXPOSE 8080
CMD ["sh", "-c", "exec node_modules/.bin/next start -H 0.0.0.0 -p ${PORT:-8080}"]
