// 晚上的安排示例。复制成自己的文件后在 schedule.json 的 planPath 里指过去（或设环境变量 PET_PLAN）。
// 怎么改：
//   · 改时间：改 start / end（24 小时制，"HH:MM"；最后一格可以写 "24:00"）。
//   · 加一格：照着下面复制一整行 { ... }，按时间顺序放好，前后格子的时间别重叠。
//   · fullscreen: true 的格子一开始，小绒会全屏陪着（陪练模式）。
//   · scene: "06-night" 的格子一开始，小绒会全屏放这张场景图说一句（约 10 秒）。
//   · face 是小图标，color 是卡片底色，state 是小秘书到点时用的动作（wave/remind/urge/yawn/happy）。
//   · 周二、周五（swapDays 里的 2 和 5）带 swap 的那格会换成 swap 里的内容。
//   · 台词不在这里，在 schedule.json 的 lines 里（按格子名字对应）。
// 改完保存就行：小绒一分钟内自己会读到。
const EVENING_PLAN = {
  // 周二、周五换格子
  swapDays: [2, 5],
  // 每格结束前几分钟，小秘书小声提醒一下
  headsUpMinutes: 2,
  slots: [
    { start: "20:30", end: "21:00", face: "☕", color: "#e8f4ff", state: "wave", name: "自由时间",
      note: "想干嘛都行，歇一会儿。" },
    { start: "21:00", end: "22:00", face: "🎨", color: "#ffd9e6", state: "wave", name: "兴趣时间",
      note: "画画、写点东西、学个新技能。" },
    { start: "22:00", end: "22:20", face: "📝", color: "#d8f5d0", state: "remind", name: "明天计划",
      note: "写下明天最重要的一两件事。",
      swap: { face: "🧹", state: "wave", name: "整理房间",
        note: "收拾桌面，把明天要用的东西放好。" } },
    { start: "22:20", end: "22:35", face: "🏃", color: "#ffe0c7", state: "happy", name: "锻炼", fullscreen: true,
      note: "热身 → 深蹲 / 俯卧撑 / 平板 ×3 轮 → 拉伸。出点汗就好。" },
    { start: "22:35", end: "23:15", face: "🎮", color: "#fff1b8", state: "wave", name: "玩",
      note: "打游戏、看剧，放松一下。" },
    { start: "23:15", end: "23:30", face: "📖", color: "#e6dcff", state: "yawn", name: "睡前读书", scene: "06-night",
      note: "读几页书，放下手机。" },
    { start: "23:30", end: "24:00", face: "😴", color: "#dfe7ef", state: "yawn", name: "睡觉", scene: "06-night",
      note: "关电脑，明天见。", noHeadsUp: true },
  ],
};
if (typeof module !== "undefined" && module.exports) module.exports = EVENING_PLAN;
