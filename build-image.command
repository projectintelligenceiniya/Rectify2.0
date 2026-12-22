#!/bin/bash
cd "$(dirname "$0")" || exit 1
echo "== Building Rectify 2.0 portable Docker image =="
if ! docker ps >/dev/null 2>&1; then echo "!! Start Docker Desktop first, then re-run."; read -n 1; exit 1; fi
docker build -f Dockerfile.govpaas -t rectify2.0:portable . || { echo "build failed"; read -n 1; exit 1; }
echo "Saving to rectify2.0-image.tar ..."
docker save rectify2.0:portable -o rectify2.0-image.tar
echo "Done -> $(pwd)/rectify2.0-image.tar"
echo "Load elsewhere with:  docker load -i rectify2.0-image.tar"
echo "Press any key to close."; read -n 1
