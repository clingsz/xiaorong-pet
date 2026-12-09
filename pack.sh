#!/bin/bash
# 打包成 ~/Desktop/小绒.app。app 里只装一个小加载器（loader.js），代码、安排、图都从这个源码文件夹现读。
# 所以 app 的内容和签名不会再变：macOS 的「文稿」权限只问一次；以后改了代码只要退出再打开小绒，不用再跑这个。
# 只有换 Electron 版本或换图标时才需要重新打包。
set -e
cd "$(dirname "$0")"
source ~/.nvm/nvm.sh >/dev/null 2>&1 || true
SRC="$(pwd)"
echo "$SRC" > srcdir.txt
STAGE="dist/stage"
rm -rf "$STAGE"; mkdir -p "$STAGE"
cp loader.js "$STAGE/"
echo "$SRC" > "$STAGE/srcdir.txt"
node -e '
const p=require("./package.json");
require("fs").writeFileSync(process.argv[1], JSON.stringify({ name: p.name, productName: p.productName, version: p.version, main: "loader.js" }, null, 2));
' "$STAGE/package.json"
ARCH=$(uname -m); [ "$ARCH" = "x86_64" ] && ARCH=x64
ICON=""; [ -f build/icon.icns ] && ICON="--icon=$SRC/build/icon.icns"
EVER=$(node -p 'require("./node_modules/electron/package.json").version')
npx electron-packager "$STAGE" 小绒 --platform=darwin --arch=$ARCH --overwrite --out=dist \
  --electron-version="$EVER" $ICON \
  --app-bundle-id=local.xiaorong.pet --extend-info="$SRC/extend-info.plist"
rm -rf ~/Desktop/小绒.app
ditto "dist/小绒-darwin-$ARCH/小绒.app" ~/Desktop/小绒.app
echo "好了：~/Desktop/小绒.app"
