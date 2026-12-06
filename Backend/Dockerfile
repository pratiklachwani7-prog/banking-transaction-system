# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c
FROM ${NODE_IMAGE} AS dependencies
WORKDIR /app/Backend
COPY Backend/package.json Backend/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

FROM ${NODE_IMAGE} AS runtime
ENV NODE_ENV=production PORT=3000
WORKDIR /app/Backend
COPY --from=dependencies --chown=node:node /app/Backend/node_modules ./node_modules
COPY --chown=node:node Backend/package.json ./
COPY --chown=node:node Backend/server.js ./
COPY --chown=node:node Backend/src ./src
COPY --chown=node:node Backend/scripts ./scripts
COPY --chown=node:node docker/worker-health.js ./docker/worker-health.js
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=30s --retries=6 CMD ["node","-e","fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"]
CMD ["node","server.js"]
