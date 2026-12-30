FROM node:22-alpine

WORKDIR /app

COPY package.json server.js settings.json menu.json ./
COPY lib ./lib
COPY public ./public

ENV NODE_ENV=production
ENV PORT=4000
ENV DATA_DIR=/data

RUN mkdir -p /data

VOLUME ["/data"]
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/shop" >/dev/null || exit 1

CMD ["node", "server.js", "--wifi"]
