// 打包进 小绒.app 的只有这个小文件：它去源码文件夹里加载真正的 main.js。
// 这样 app 本身永远不变（签名不变），macOS 只问一次「文稿」权限；改代码只要重开 app，不用重新打包。
'use strict';
const fs = require('fs');
const path = require('path');
const src = fs.readFileSync(path.join(__dirname, 'srcdir.txt'), 'utf8').trim();
require(path.join(src, 'main.js'));
