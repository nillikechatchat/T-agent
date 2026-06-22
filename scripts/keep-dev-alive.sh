#!/usr/bin/env bash
# Dev server 守护脚本 - 持续保活，确保 dev server 稳定运行
# 用于解决 dev server 偶尔被杀的问题

cd /home/z/my-project

LOG_FILE=dev.log
PID_FILE=/tmp/t-agent-dev.pid

# 检查 dev server 是否存活
is_alive() {
  if [ -f "$PID_FILE" ]; then
    local pid
    pid=$(cat "$PID_FILE")
    if kill -0 "$pid" 2>/dev/null; then
      return 0
    fi
  fi
  # 兜底：检查进程名
  if pgrep -f "next-server" > /dev/null 2>&1; then
    return 0
  fi
  return 1
}

start_dev() {
  echo "[$(date '+%H:%M:%S')] Starting dev server..."
  # 用 setsid 完全脱离控制终端
  setsid bash -c "exec bun run dev > $LOG_FILE 2>&1" < /dev/null > /dev/null 2>&1 &
  local pid=$!
  echo "$pid" > "$PID_FILE"
  # 等待启动
  for i in 1 2 3 4 5 6; do
    sleep 5
    if pgrep -f "next-server" > /dev/null 2>&1; then
      echo "[$(date '+%H:%M:%S')] Dev server started (next-server PID $(pgrep -f next-server | head -1))"
      return 0
    fi
  done
  echo "[$(date '+%H:%M:%S')] Failed to start"
  return 1
}

# 主循环
while true; do
  if ! is_alive; then
    start_dev
  fi
  sleep 20
done
