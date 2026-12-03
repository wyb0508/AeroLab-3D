#!/bin/sh
set -eu
# Prefer an explicitly configured Docker daemon. The local Mac installation is user-scoped.
dedicated=""
runtime="${HOME}/.local/share/aerolab-runtime/bin"
if ! command -v docker >/dev/null 2>&1 && [ -x "$runtime/docker" ]; then
  export PATH="$runtime:$PATH"
  if ! docker --context colima-aerolab info >/dev/null 2>&1; then
    case "${1:-up}" in
      up) colima start aerolab --activate=false ;;
      stop) exit 0 ;;
      *) echo "AeroLab 的 Docker 虚拟机已停止。" >&2; exit 1 ;;
    esac
  fi
  export DOCKER_CONTEXT=colima-aerolab
  dedicated=1
fi
if ! command -v docker >/dev/null 2>&1; then
  echo "请启动 Docker Desktop 或安装 Docker Engine 与 Compose。" >&2
  exit 1
fi
case "${1:-up}" in
  up)
    if [ -n "$dedicated" ]; then
      # The provisioned Colima profile already has the native ARM runtime layers in its engine cache.
      http_proxy=$(docker info --format '{{.HTTPProxy}}')
      https_proxy=$(docker info --format '{{.HTTPSProxy}}')
      export http_proxy https_proxy
      DOCKER_BUILDKIT=0 docker build --build-arg http_proxy --build-arg https_proxy -t aerolab-openfoam:local services/openfoam
      exec docker compose up -d --no-build --wait
    fi
    exec docker compose up -d --build --wait ;;
  stop) exec docker compose stop ;;
  logs) exec docker compose logs --tail 100 -f ;;
  verify) exec docker compose exec -T openfoam python3 verify_case.py "${2:?请提供作业 ID}" ;;
  *) echo "Usage: openfoam-local.sh [up|stop|logs|verify JOB]" >&2; exit 2 ;;
esac
