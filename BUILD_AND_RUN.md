# Rectify 2.0 — Docker package

This folder contains the complete Rectify 2.0 application and everything needed
to build and run it as a Docker container.

## What's inside
- `index.html`      — the full Rectify 2.0 app (single file)
- `server.js`       — tiny dependency-free Node static server (serves on $PORT)
- `package.json`    — Node metadata
- `Dockerfile`      — AIrBASE image (GovTech `gdssingapore/airbase:node-22` base, port 3000)
- `Dockerfile.govpaas` — portable image (public `node:22-alpine` base) for hosting anywhere
- `airbase.json`    — AIrBASE project config (project-intelligence/rectify)
- `DEPLOY-AIRBASE.md` — how to deploy to AIrBASE
- `backend/`        — optional API scaffold (Google Drive / FormSG / uploads)

## Build & run locally (needs Docker running)
```bash
# AIrBASE base:
docker build -t rectify2.0:latest .
docker run -p 3000:3000 rectify2.0:latest        # open http://localhost:3000

# Portable base (for IT to host anywhere):
docker build -f Dockerfile.govpaas -t rectify2.0:portable .
docker run -p 8080:8080 rectify2.0:portable      # open http://localhost:8080
```

## Produce a single portable image file (for handoff)
Double-click `build-image.command`, or:
```bash
docker build -f Dockerfile.govpaas -t rectify2.0:portable .
docker save rectify2.0:portable -o rectify2.0-image.tar
# IT loads it with:  docker load -i rectify2.0-image.tar
```
