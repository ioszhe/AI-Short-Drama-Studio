#!/usr/bin/env bash
# 一键启动工作台（Vite web 版）并在浏览器打开 http://localhost:5173/#/studio
set -euo pipefail
cd "$(dirname "$0")/.."

PORT=5173
URL="http://localhost:${PORT}/#/studio"
LOG="/tmp/ai-short-drama-studio-dev.log"

# 定位 node/npm（脚本可能在无 GUI shell PATH 的环境下运行；/usr/local/bin 存在坏的 npm 软链，需同时校验 node）
if ! command -v npm >/dev/null 2>&1 || ! command -v node >/dev/null 2>&1; then
  for d in /opt/homebrew/bin /usr/local/bin "$HOME/.volta/bin" "$HOME/.nvm/versions/node"/*/bin; do
    if [ -x "$d/node" ] && [ -x "$d/npm" ]; then
      export PATH="$d:$PATH"
      break
    fi
  done
fi
command -v npm >/dev/null 2>&1 || { echo "找不到 npm，请确认 Node.js 已安装"; exit 1; }

port_up() {
  curl -sf -o /dev/null "http://localhost:${PORT}/" 2>/dev/null
}

if port_up; then
  echo "工作台已在运行：${URL}"
else
  echo "启动开发服务器（日志：${LOG}）..."
  nohup npm run web >"${LOG}" 2>&1 &
  DEV_PID=$!
  for i in $(seq 1 60); do
    if port_up; then break; fi
    if ! kill -0 "${DEV_PID}" 2>/dev/null; then
      echo "启动失败，最近日志："; tail -20 "${LOG}"; exit 1
    fi
    sleep 1
  done
  port_up || { echo "启动超时，最近日志："; tail -20 "${LOG}"; exit 1; }
  echo "已启动：${URL}"
fi

# 在已运行的浏览器里找 localhost:5173 的标签：找到就刷新并前置，没找到才开新页
refresh_existing_tab() {
  local prefix="http://localhost:${PORT}"
  local app
  for app in "ego lite" "Google Chrome"; do
    # 仅当浏览器进程已在运行时才查询，避免 osascript 把它拉起来
    if ! osascript -e 'tell application "System Events" to (name of processes) contains "'"${app}"'"' >/dev/null 2>&1; then
      continue
    fi
    local found
    found=$(osascript <<APPLESCRIPT
tell application "${app}"
  repeat with w in windows
    repeat with t in tabs of w
      if URL of t starts with "${prefix}" then
        reload t
        set index of w to 1
        activate
        return "true"
      end if
    end repeat
  end repeat
  return "false"
end tell
APPLESCRIPT
)
    if [ "${found}" = "true" ]; then
      return 0
    fi
  done
  return 1
}

if refresh_existing_tab; then
  echo "已刷新工作台标签页：${URL}"
else
  open "${URL}"
  echo "已在浏览器打开：${URL}"
fi
