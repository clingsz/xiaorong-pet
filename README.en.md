# Xiaorong · 小绒

**English** · [中文](README.md)

<p align="center"><img src="docs/media/hero.gif" width="360" alt="Xiaorong"></p>

An anime desktop pet that lives in the corner of your screen: she reminds you of your evening plan, reacts when you click her, and can keep you company while you exercise or chat. (Electron, macOS)

## Features

**A dozen expressions** — click, pat or poke her too much and she gets dizzy; when idle she breathes and blinks.

<img src="docs/media/expressions.png" width="480" alt="Expressions">

**Full-body actions** — dance, jump, cheer, and a full-screen workout buddy mode.

<img src="docs/media/actions.gif" width="480" alt="Full-body actions">

**Daily scenes** — scenes picked by time, season and weather, shown full-screen for a few seconds with a line from her.

<img src="docs/media/scene-08-sakura-catch.gif" width="480" alt="Sakura"> <img src="docs/media/scene-02-cafe-wave.gif" width="480" alt="Cafe">

**Timed reminders** — pops up when a slot in your plan starts and gives a quiet heads-up two minutes before it ends. Weather from Open-Meteo, no API key.

## Install

```
git clone https://github.com/clingsz/xiaorong-pet.git && cd xiaorong-pet && npm install && npm start
```

Tests: `npm test`

## Config

- Copy `schedule.example.json` to `schedule.json` (git-ignored) and edit it. Lines, hotkeys and weather city live here.
- Plan slots: see `plan/evening.example.js`. To use your own file, set `planPath` in the config or the `PET_PLAN` env var.

## Hotkeys

| Key | Action |
|---|---|
| `⌘⌥P` | Show / hide |
| `⌘⌥O` | Tonight's plan |
| `⌘⌥H` | Chat history |
| `⌘⌥F` | Workout mode |
| `⌘⌥K` | Scene |
| `⌘⌥G` | Gallery |

Change them under `hotkeys` in the config.

## Chat (optional)

With the [Claude Code](https://claude.com/claude-code) `claude` CLI installed and logged in, Xiaorong opens a background session on your own account to chat with you. Without it, everything else still works.

## License

Code: MIT. Art is AI-generated. Lines in the app are in Chinese.
