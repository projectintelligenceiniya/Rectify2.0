# Rectify 2.0 — AIrBASE-compliant image (GovTech base, non-root app user, $PORT).
FROM gdssingapore/airbase:node-22
WORKDIR /app
COPY --chown=app:app package.json ./
COPY --chown=app:app server.js ./
COPY --chown=app:app index.html sorter.js certificate.js sample.js config.js browser-host.js ./
COPY --chown=app:app lib ./lib
COPY --chown=app:app vendor ./vendor
COPY --chown=app:app defects ./defects
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    DATA_DIR=/tmp/rectify-data
USER app
EXPOSE 3000
CMD ["node", "server.js"]
