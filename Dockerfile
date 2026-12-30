# Trainer Ledger production image. Use and settings: "Run in a container" in README.md.
#   docker build -t trainer-ledger .

# Node 26 (package.json engines), pinned to a multi-architecture digest.
ARG NODE_IMAGE=node:26.15.1-trixie-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e

# The output is plain JavaScript, so it is built natively whatever the target architecture.
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /src
COPY package.json package-lock.json .npmrc ./
RUN npm ci --ignore-scripts
COPY . .
RUN npm run build

FROM ${NODE_IMAGE} AS runtime
# The build bundles its dependencies and the app runs plain `node`, so there is no node_modules or npm here.
RUN rm -rf /usr/local/lib/node_modules /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
	&& install -d -o 1000 -g 1000 -m 0700 /data
WORKDIR /app
COPY package.json server.js ./
COPY content ./content
# The backup, restore and content-check commands, with the modules they import.
COPY scripts ./scripts
COPY src/lib/server/config.ts ./src/lib/server/
COPY src/lib/server/backup ./src/lib/server/backup
COPY src/lib/server/db ./src/lib/server/db
COPY src/lib/server/documents ./src/lib/server/documents
COPY src/lib/server/presentations ./src/lib/server/presentations
COPY src/lib/server/standards ./src/lib/server/standards
COPY --from=build /src/build ./build
# /data is the only writable path. SQLite would otherwise put large temporary files in /tmp.
ENV NODE_ENV=production \
	HOST=0.0.0.0 \
	PORT=3000 \
	TRAINER_LEDGER_DATA_DIR=/data \
	TRAINER_LEDGER_CUSTOM_CONTENT_DIR=/data/custom-content \
	SQLITE_TMPDIR=/data
USER 1000:1000
EXPOSE 3000
STOPSIGNAL SIGTERM
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s \
	CMD ["node", "-e", "fetch(`http://127.0.0.1:${process.env.PORT}/health`).then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "server.js"]
