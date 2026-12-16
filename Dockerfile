# syntax=docker/dockerfile:1
# Path of Building 2 - web version.
#
# Two inputs:
#   the build context   our own code (the web/ folder of this repository)
#   the "upstream" one  a checkout of PathOfBuilding-PoE2 (its src/, runtime/lua/, manifest.xml)
# Locally both are this repository; on the server the update task points "upstream" at a
# separate clone so new upstream versions can be built without touching our code.
#
#   docker compose -f web/compose.yml build

# --- LuaJIT, the same revision upstream tests against, plus the one C module the engine needs
FROM alpine:3.21 AS luajit
RUN apk add --no-cache build-base git
ARG LUAJIT_COMMIT=2460b3ff93a1c955de3d62cfc825de7d68dc272e
RUN git clone https://github.com/LuaJIT/LuaJIT /opt/LuaJIT \
	&& cd /opt/LuaJIT && git checkout "$LUAJIT_COMMIT" \
	&& make -j"$(nproc)" && make install PREFIX=/opt/lj \
	&& ln -sf "$(ls /opt/lj/bin | grep -m1 '^luajit-')" /opt/lj/bin/luajit
ARG LUAUTF8_VERSION=0.1.6
RUN git clone --depth 1 --branch "$LUAUTF8_VERSION" https://github.com/starwing/luautf8 /opt/luautf8 \
	&& mkdir -p /opt/lj/lib/lua/5.1 \
	&& gcc -O2 -shared -fPIC -I/opt/lj/include/luajit-2.1 /opt/luautf8/lutf8lib.c -o /opt/lj/lib/lua/5.1/lua-utf8.so

# --- Server
FROM node:22-alpine AS server-build
WORKDIR /build
COPY server/package.json server/package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY server/tsconfig.json ./
COPY server/src ./src
RUN npm run build && npm prune --omit=dev

# --- Browser app
FROM node:22-alpine AS app-build
WORKDIR /build
COPY app/package.json app/package-lock.json ./
RUN npm ci --no-fund --no-audit
COPY app/ ./
RUN npm run build

# --- Runtime
FROM node:22-alpine
RUN apk add --no-cache zlib libgcc
COPY --from=luajit /opt/lj /usr/local
WORKDIR /app
# The calculation engine, exactly as upstream ships it.
COPY --from=upstream src ./src
COPY --from=upstream runtime/lua ./runtime/lua
COPY --from=upstream manifest.xml help.txt changelog.txt ./
COPY engine ./web/engine
COPY tests/fixtures ./web/tests/fixtures
COPY presets ./web/presets
COPY filters ./web/filters
COPY --from=server-build /build/dist ./web/server/dist
COPY --from=server-build /build/node_modules ./web/server/node_modules
COPY server/package.json ./web/server/package.json
COPY --from=app-build /build/dist ./web/app/dist
RUN mkdir -p /data /state && chown node:node /data
ENV NODE_ENV=production \
	POB_REPO=/app \
	POB_APP_DIR=/app/web/app/dist \
	POB_DATA_DIR=/data \
	POB_STATE_DIR=/state \
	POB_LUAJIT=/usr/local/bin/luajit \
	PORT=8092
USER node
EXPOSE 8092
WORKDIR /app/web/server
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:8092/api/health || exit 1
CMD ["node", "dist/index.js"]
