# syntax=docker/dockerfile:1
ARG NODE_IMAGE=node:26-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c
ARG NGINX_IMAGE=nginxinc/nginx-unprivileged:1.29-alpine@sha256:0c79d56aee561a1d81c63f00eee5fb5fe29279560cdc55e91425133104c7fbe6
FROM ${NODE_IMAGE} AS build
WORKDIR /app/Frontend
COPY Frontend/package.json Frontend/package-lock.json ./
RUN npm ci --ignore-scripts
COPY Frontend/ ./
RUN npm run build

FROM ${NGINX_IMAGE} AS runtime
COPY docker/nginx-main.conf /etc/nginx/nginx.conf
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY docker/banking-proxy-log-filter.awk /usr/local/lib/banking-proxy-log-filter.awk
COPY --chmod=755 docker/banking-nginx-entrypoint.sh /usr/local/bin/banking-nginx-entrypoint.sh
COPY --from=build /app/Frontend/dist /usr/share/nginx/html
USER 101
ENTRYPOINT ["/usr/local/bin/banking-nginx-entrypoint.sh"]
CMD ["nginx", "-g", "daemon off;"]
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=5s --retries=6 CMD ["wget","-q","-O","/dev/null","http://127.0.0.1:8080/"]
