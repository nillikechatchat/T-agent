#!/usr/bin/env bash
# 完整端到端测试脚本 - 在单个 bash 会话内完成，避免 dev server 被杀
set -e
cd /home/z/my-project

export ADMIN_PASSWORD=test123456

# 清理旧进程
pkill -9 -f "next-server" 2>/dev/null || true
pkill -9 -f "next dev" 2>/dev/null || true
sleep 2
rm -rf .next 2>/dev/null

# 启动 dev server
nohup bun run dev > dev.log 2>&1 &
DEV_PID=$!
echo "[STEP 1] Dev PID=$DEV_PID"

# 等待启动
for i in 1 2 3 4 5 6; do
  sleep 5
  if pgrep -f "next-server" > /dev/null 2>&1; then
    echo "[STEP 2] Dev server ready ($((i*5))s)"
    break
  fi
done

if ! pgrep -f "next-server" > /dev/null 2>&1; then
  echo "[FAIL] Dev server not alive"
  tail -20 dev.log
  exit 1
fi

# 测试 1: HTTP 端点
echo ""
echo "[STEP 3] HTTP tests"
curl -s -o /dev/null -w "GET /login → HTTP %{http_code}\n" --max-time 15 http://localhost:3000/login
curl -s -o /dev/null -w "GET / (no auth) → HTTP %{http_code}\n" --max-time 15 http://localhost:3000/
curl -s -o /dev/null -w "GET /api/runtimes (no auth) → HTTP %{http_code}\n" --max-time 15 http://localhost:3000/api/runtimes

# 测试 2: 登录 API
echo ""
echo "[STEP 4] Login API"
LOGIN_RESP=$(curl -s --max-time 30 -X POST http://localhost:3000/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"username":"admin","password":"test123456"}' \
  -c /tmp/cookies.txt)
echo "Login response: $LOGIN_RESP"

# 提取 session cookie
SESSION=$(grep t-agent-session /tmp/cookies.txt | awk '{print $NF}')
echo "Session cookie: ${SESSION:0:32}..."

# 测试 3: 带 session 的 API
echo ""
echo "[STEP 5] Authenticated API tests"
curl -s -o /dev/null -w "GET /api/runtimes (auth) → HTTP %{http_code}\n" --max-time 30 \
  -b "t-agent-session=$SESSION" http://localhost:3000/api/runtimes
echo "Runtimes response (first 2000 chars):"
curl -s --max-time 30 -b "t-agent-session=$SESSION" http://localhost:3000/api/runtimes | head -c 2000
echo ""

# 测试 4: 浏览器登录
echo ""
echo "[STEP 6] Browser login"
agent-browser open http://localhost:3000/login 2>&1 | tail -2
sleep 3
agent-browser snapshot -i 2>&1 | head -8
agent-browser fill @e2 "admin" 2>&1 | tail -1
agent-browser fill @e3 "test123456" 2>&1 | tail -1
sleep 1
agent-browser click @e4 2>&1 | tail -1
sleep 5
echo "URL after login: $(agent-browser get url 2>&1)"
agent-browser snapshot -i 2>&1 | head -15

# 测试 5: 导航到设置页
echo ""
echo "[STEP 7] Navigate to Settings"
agent-browser open http://localhost:3000/ 2>&1 | tail -2
sleep 3
# 查找设置入口
agent-browser snapshot -i 2>&1 | grep -i "设置\|setting" | head -5
# 点击设置
agent-browser find text "设置" click 2>&1 | tail -2 || true
sleep 3
agent-browser snapshot -i 2>&1 | grep -i "运行时\|runtime\|atomcode\|hermes" | head -10

# 测试 6: dev.log 错误检查
echo ""
echo "[STEP 8] Error check"
EDGE_ERRS=$(grep -c "Edge Runtime" dev.log 2>/dev/null || echo "0")
echo "Edge Runtime errors: $EDGE_ERRS"
OTHER_ERRS=$(grep -i "error" dev.log 2>&1 | grep -v "Ecmascript\|Edge Runtime\|Learn More\|Import trace\|crypto\|auth.ts\|^\s*\^\|telemetry\|deprecated\|console.error" | wc -l)
echo "Other errors: $OTHER_ERRS"

echo ""
echo "[DONE] Dev server still alive: $(pgrep -f 'next-server' > /dev/null && echo YES || echo NO)"
