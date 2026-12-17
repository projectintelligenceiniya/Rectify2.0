# Rectify 2.0 API — container for GovTech PaaS (GCC) / AIrBASE.
# Non-root, listens on $PORT, all config via environment variables.
FROM gdssingapore/airbase:node-22-builder AS builder
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install --omit=dev

FROM gdssingapore/airbase:node-22
WORKDIR /app
COPY --from=builder --chown=app:app /app/node_modules ./node_modules
COPY --chown=app:app package.json ./
COPY --chown=app:app server.js ./
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000
USER app
EXPOSE 3000
CMD ["node", "server.js"]
