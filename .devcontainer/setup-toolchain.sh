#!/usr/bin/env bash
# 由 devcontainer.json 的 postCreateCommand 调用。
# 容器可写层在重建后被丢弃，本脚本把工具链和依赖装回同一状态。
set -euo pipefail

# .nvmrc 不存在时的兜底，与宿主当前 Node 版本一致。
FALLBACK_NODE_VERSION="22.14.0"

# 与 devcontainer.json 的 remoteUser 一致。
# chown 目标必须写死：脚本以 root 身份跑时 id -un 得到 root，
# chown 会变成静默空操作，症状是后续工具报无谓的权限错。
DEV_USER="codespace"

NVM_DIR="/usr/local/share/nvm"   # 镜像自带 nvm，不是 ~/.nvm
export NVM_DIR

log() { printf '\n[%s] %s\n' "$(date +%H:%M:%S)" "$*"; }

if [ -f .nvmrc ]; then
  NODE_VERSION="$(tr -d ' \t\r\n' < .nvmrc)"
else
  NODE_VERSION="$FALLBACK_NODE_VERSION"
  log "未找到 .nvmrc，回落到 ${NODE_VERSION}"
fi

log "放行 npm install scripts"
# npm 12 起默认拦截依赖的 install scripts，原生构建会被跳过，之后表现为缺二进制。
npm config set allow-scripts=pnpm,node-pty,koffi,esbuild --location=user

log "安装 Node ${NODE_VERSION}"
# shellcheck disable=SC1091
. "$NVM_DIR/nvm.sh"
nvm install "$NODE_VERSION"
nvm alias default "$NODE_VERSION"
nvm use default    # 同步 $NVM_DIR/current 软链，新终端才拿得到新版本

log "安装全局 CLI"
npm install -g npm@latest --no-fund --no-audit --progress=false
# --force：镜像自带 pnpm，重装时会因 pnpx 这个已存在的符号链接报 EEXIST。
# 重建容器时这条脚本会重复跑，必须幂等，不能让残留状态把重建卡死。
npm install -g pnpm@latest --no-fund --no-audit --progress=false --force

log "安装项目依赖"
# pnpm 12 不再读 package.json 里的 pnpm.onlyBuiltDependencies，改用 --allow-build 参数；
# 宿主机的 pnpm 10 仍然只认 package.json 那个键，所以两处都要留。
pnpm install --allow-build esbuild --allow-build spawn-sync

log "完成，实际生效版本："
node --version
npm --version
pnpm --version
