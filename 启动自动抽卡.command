#!/bin/bash
# 100bcards 全自动抽卡 - 一键启动器（双击运行）
# 功能：启动专用 Edge 实例 → 打开游戏 → 注入脚本 → 自动开始抽卡

DIR="$(cd "$(dirname "$0")" && pwd)"
EDGE="/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge"
PROFILE="$HOME/edge-debug-profile"
PORT=9222

echo "▶ 100bcards 自动抽卡启动器"

# 1) 调试端口已在运行就直接注入，否则重启 Edge
if curl -s -m 3 "http://127.0.0.1:$PORT/json/version" > /dev/null 2>&1; then
  echo "✓ Edge 调试实例已在运行"
else
  echo "… 正在启动专用 Edge（会先退出当前的 Edge）"
  osascript -e 'quit app "Microsoft Edge"' 2>/dev/null
  sleep 3
  pgrep -x "Microsoft Edge" >/dev/null && { pkill -x "Microsoft Edge"; sleep 2; }
  "$EDGE" --user-data-dir="$PROFILE" --remote-debugging-port=$PORT \
          --no-first-run --no-default-browser-check \
          "https://100bcards.com/" > /dev/null 2>&1 &
  echo "… 等待页面加载（约 30 秒，这个游戏页面很大）"
  sleep 30
fi

# 2) 注入脚本并自动开始
echo "… 注入自动抽卡脚本"
cd "$DIR" && python3 cdp_inject.py

echo ""
echo "✅ 完成！Edge 里已自动开始抽卡，右上角面板可停止/调整"
echo "   本窗口可以关掉，不影响抽卡运行"
read -n 1 -s -r -p "按任意键关闭本窗口..."
