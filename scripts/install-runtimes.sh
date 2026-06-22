#!/usr/bin/env bash
# ====================================================
# T-agent 运行时一键安装脚本
# 安装所有支持的 CLI 运行时：Hermes / OpenClaw / Kimi / MiniMax / MiMo / AtomCode
#
# 用法：
#   bash scripts/install-runtimes.sh           # 安装全部
#   bash scripts/install-runtimes.sh atomcode  # 仅安装 AtomCode
#   bash scripts/install-runtimes.sh hermes openclaw  # 安装指定
# ====================================================

set -e

# 颜色输出
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

info()  { echo -e "${BLUE}[INFO]${NC}  $*"; }
ok()    { echo -e "${GREEN}[OK]${NC}    $*"; }
warn()  { echo -e "${YELLOW}[WARN]${NC}  $*"; }
err()   { echo -e "${RED}[ERR]${NC}    $*"; }

# 检测命令是否存在
has() { command -v "$1" >/dev/null 2>&1; }

# 平台检测
detect_platform() {
  local os arch
  os=$(uname -s | tr '[:upper:]' '[:lower:]')
  arch=$(uname -m)
  case "$arch" in
    x86_64|amd64) arch="x64" ;;
    arm64|aarch64) arch="arm64" ;;
    *) arch="$arch" ;;
  esac
  echo "${os}-${arch}"
}

# ====================================================
# Node.js / npm 检测（部分运行时依赖）
# ====================================================
check_node() {
  if ! has node; then
    warn "未检测到 Node.js，部分运行时（OpenClaw/MMX）需要 Node.js >= 18"
    warn "请先安装：https://nodejs.org/"
    return 1
  fi
  ok "Node.js $(node -v) 已安装"
  return 0
}

# ====================================================
# 1. Hermes Agent CLI
# ====================================================
install_hermes() {
  info "安装 Hermes Agent CLI..."
  if has hermes; then
    ok "hermes 已安装：$(hermes --version 2>/dev/null | head -1)"
    return 0
  fi
  # NousResearch Hermes Agent 官方安装脚本
  if has curl; then
    curl -fsSL https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash
  elif has wget; then
    wget -qO- https://raw.githubusercontent.com/NousResearch/hermes-agent/main/scripts/install.sh | bash
  else
    err "需要 curl 或 wget"
    return 1
  fi
  ok "Hermes Agent 安装完成"
}

# ====================================================
# 2. OpenClaw CLI（npm 全局）
# ====================================================
install_openclaw() {
  info "安装 OpenClaw CLI..."
  if has openclaw; then
    ok "openclaw 已安装：$(openclaw --version 2>/dev/null | head -1)"
    return 0
  fi
  if ! has npm; then
    err "需要 npm (Node.js)"
    return 1
  fi
  npm install -g openclaw
  ok "OpenClaw 安装完成"
}

# ====================================================
# 3. Kimi Code CLI（月之暗面）
# ====================================================
install_kimi() {
  info "安装 Kimi Code CLI..."
  if has kimi; then
    ok "kimi 已安装：$(kimi --version 2>/dev/null | head -1)"
    return 0
  fi
  # 月之暗面 Kimi Code 安装脚本
  if has curl; then
    curl -fsSL https://moonshotai.github.io/kimi-code/install.sh | bash
  else
    err "需要 curl"
    return 1
  fi
  ok "Kimi Code 安装完成"
}

# ====================================================
# 4. MiniMax MMX-CLI（npm 全局）
# ====================================================
install_minimax() {
  info "安装 MiniMax MMX-CLI..."
  if has mmx; then
    ok "mmx 已安装：$(mmx --version 2>/dev/null | head -1)"
    return 0
  fi
  if ! has npm; then
    err "需要 npm (Node.js)"
    return 1
  fi
  npm install -g mmx-cli
  ok "MiniMax MMX-CLI 安装完成"
}

# ====================================================
# 5. MiMo Code CLI（小米）
# ====================================================
install_mimo() {
  info "安装 MiMo Code CLI..."
  if has mimo; then
    ok "mimo 已安装：$(mimo --version 2>/dev/null | head -1)"
    return 0
  fi
  # 小米 MiMo Code 安装脚本
  if has curl; then
    curl -fsSL https://mimo.xiaomi.com/mimocode/install.sh | bash
  else
    err "需要 curl"
    return 1
  fi
  ok "MiMo Code 安装完成"
}

# ====================================================
# 6. AtomCode CLI（atomcode.atomgit.com）
# 官方文档：https://atomcode.atomgit.com/docs/getting-started.html
# 安装方式：curl 一键安装或从源码构建（Rust 1.88+）
# ====================================================
install_atomcode() {
  info "安装 AtomCode CLI..."
  if has atomcode; then
    ok "atomcode 已安装：$(atomcode --version 2>/dev/null | head -1)"
    return 0
  fi
  # AtomCode 官方安装脚本
  if has curl; then
    info "通过官方脚本安装（curl）..."
    curl -fsSL https://atomcode.atomgit.com/install.sh | bash
  elif has wget; then
    info "通过官方脚本安装（wget）..."
    wget -qO- https://atomcode.atomgit.com/install.sh | bash
  else
    err "需要 curl 或 wget"
    return 1
  fi

  # 验证安装
  if has atomcode; then
    ok "AtomCode 安装完成：$(atomcode --version 2>/dev/null | head -1)"
    info "首次使用需登录或配置模型："
    info "  - AtomGit OAuth 一键登录（最省事）"
    info "  - 或在 ~/.atomcode/config.toml 配置任意 OpenAI 兼容 API Key"
    info "  - 文档：https://atomcode.atomgit.com/docs/login.html"
  else
    warn "atomcode 命令未在 PATH 中，可能需要重新打开终端或 source ~/.bashrc"
    warn "若安装失败，可从源码构建（需 Rust 1.88+）："
    warn "  git clone https://atomgit.com/atomgit_atomcode/atomcode.git"
    warn "  cd atomcode && cargo install --path ."
  fi
}

# ====================================================
# 主流程
# ====================================================
main() {
  echo -e "${BLUE}====================================================${NC}"
  echo -e "${BLUE}  T-agent 运行时一键安装脚本${NC}"
  echo -e "${BLUE}  平台：$(detect_platform)${NC}"
  echo -e "${BLUE}====================================================${NC}"
  echo

  check_node || true

  local targets=("$@")
  if [ ${#targets[@]} -eq 0 ]; then
    # 默认安装全部
    targets=(hermes openclaw kimi minimax mimo atomcode)
  fi

  local failed=()
  for t in "${targets[@]}"; do
    echo
    case "$t" in
      hermes|Hermes)         install_hermes   || failed+=("hermes") ;;
      openclaw|OpenClaw)     install_openclaw || failed+=("openclaw") ;;
      kimi|Kimi|kimi-code)   install_kimi     || failed+=("kimi") ;;
      minimax|MiniMax|mmx|minimax-code) install_minimax || failed+=("minimax") ;;
      mimo|MiMo|mimo-code)   install_mimo     || failed+=("mimo") ;;
      atomcode|AtomCode|atom-code) install_atomcode || failed+=("atomcode") ;;
      *)
        err "未知运行时：$t"
        err "支持：hermes openclaw kimi minimax mimo atomcode"
        exit 1
        ;;
    esac
  done

  echo
  echo -e "${BLUE}====================================================${NC}"
  if [ ${#failed[@]} -eq 0 ]; then
    ok "全部安装完成"
  else
    warn "以下运行时安装失败：${failed[*]}"
    warn "请查看上方日志，或参考官方文档手动安装"
  fi
  echo -e "${BLUE}====================================================${NC}"
}

main "$@"
