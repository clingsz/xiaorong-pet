# 小绒 · Xiaorong

[English](README.en.md) · **中文**

<p align="center"><img src="docs/media/hero.gif" width="360" alt="小绒"></p>

住在桌面右下角的二次元小秘书：到点提醒晚上的安排，点她会有反应，还能陪你锻炼、聊天。（Electron，macOS）

## 功能

**十几种表情** — 点她、摸头、连点会头晕，平时会呼吸、眨眼。

<img src="docs/media/expressions.png" width="480" alt="表情">

**全身动作** — 跳舞、跳一跳、加油、陪你锻炼（全屏陪练模式）。

<img src="docs/media/actions.gif" width="480" alt="全身动作">

**日常场景** — 按时间、季节和天气换场景，全屏放一会儿再说一句话。

<img src="docs/media/scene-08-sakura-catch.gif" width="480" alt="樱花"> <img src="docs/media/scene-02-cafe-wave.gif" width="480" alt="咖啡馆">

**到点提醒** — 按你的安排表到点跳出来，结束前两分钟小声提示一下。天气用 Open-Meteo，不用 key。

## 安装

```
git clone https://github.com/clingsz/xiaorong-pet.git && cd xiaorong-pet && npm install && npm start
```

测试：`npm test`

## 配置

- 复制 `schedule.example.json` 为 `schedule.json` 再改（已在 .gitignore 里）。台词、快捷键、天气城市都在这里。
- 安排格子看 `plan/evening.example.js`。用自己的文件时在配置里写 `planPath`，或设环境变量 `PET_PLAN`。

## 快捷键

| 键 | 作用 |
|---|---|
| `⌘⌥P` | 显示 / 隐藏 |
| `⌘⌥O` | 今晚安排 |
| `⌘⌥H` | 聊天记录 |
| `⌘⌥F` | 陪练 |
| `⌘⌥K` | 场景 |
| `⌘⌥G` | 相册 |

在配置的 `hotkeys` 里可以改。

## 聊天（可选）

装好 [Claude Code](https://claude.com/claude-code) 的 `claude` 命令行并登录后，小绒会用你自己的账号开一个后台会话陪你聊。没有 `claude` 时其他功能照常。

## 许可

代码 MIT。图片为 AI 生成。
