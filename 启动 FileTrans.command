#!/bin/bash
cd "$(dirname "$0")"

echo "========================================"
echo "  FileTrans 文件传输工具"
echo "========================================"
echo ""

if ! command -v node &>/dev/null; then
  echo "未检测到 Node.js，请先安装：https://nodejs.org"
  echo ""
  read -r -p "按回车键关闭..."
  exit 1
fi

if [ ! -d "node_modules" ]; then
  echo "首次运行，正在安装依赖..."
  npm install
  echo ""
fi

PORT=3847
OLD_PID=$(lsof -ti :"$PORT" 2>/dev/null)
if [ -n "$OLD_PID" ]; then
  echo "检测到端口 $PORT 已被占用，正在结束旧进程..."
  kill $OLD_PID 2>/dev/null
  sleep 1
fi

echo ""
echo "正在启动服务..."
npm start &

SERVER_PID=$!

# 等待服务真正就绪（最多等 ~6 秒）
echo "等待服务启动..."
for i in {1..15}; do
  if curl -s --max-time 1 "http://localhost:${PORT}/api/info" >/dev/null 2>&1; then
    break
  fi
  sleep 0.4
done

# 自动打开电脑端页面
echo "浏览器已自动打开 http://localhost:${PORT}"
open "http://localhost:${PORT}" >/dev/null 2>&1 || echo "（未能自动打开浏览器，请手动访问 http://localhost:${PORT}）"

echo ""
echo "服务已启动，终端会保持运行。"
echo "手机端地址请查看上方服务输出的提示。"
echo "关闭本窗口即可停止服务。"
echo ""

# 等待服务进程结束
wait $SERVER_PID

echo ""
echo "服务已停止"
read -r -p "按回车键关闭窗口..."
