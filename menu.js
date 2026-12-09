// "⋯" 菜单里的几行：图标 + 短字。页面和测试都用这一份。
'use strict';
const MENU = [
  { id: 'panel', emoji: '📅', label: '今晚安排' },
  { id: 'history', emoji: '💬', label: '聊天记录' },
  { id: 'scene', emoji: '🖼', label: '看看小绒' },
  { id: 'gallery', emoji: '📖', label: '相册' },
  { id: 'exercise', emoji: '🏃', label: '陪我锻炼' },
  { id: 'mute', emoji: '🔔', label: '声音', emojiOn: '🔇', labelOn: '静音' },
  { id: 'keys', emoji: '⌨️', label: '快捷键' },
];
const KEY_LABELS = { toggleShow: '出来 / 藏起来', togglePanel: '今晚安排', toggleHistory: '聊天记录', toggleScene: '看看小绒', toggleGallery: '相册', toggleExercise: '陪我锻炼' };

// muted=true 时那一行显示「🔇 静音」（现在的状态）
function menuRows(muted) {
  return MENU.map((m) => (m.id === 'mute' && muted ? { id: m.id, emoji: m.emojiOn, label: m.labelOn } : { id: m.id, emoji: m.emoji, label: m.label }));
}

// "Command+Alt+P" → "⌘⌥P"
function prettyKey(acc) {
  const map = { command: '⌘', cmd: '⌘', commandorcontrol: '⌘', cmdorctrl: '⌘', alt: '⌥', option: '⌥', shift: '⇧', control: '⌃', ctrl: '⌃' };
  return String(acc).split('+').map((p) => map[p.toLowerCase()] || p.toUpperCase()).join('');
}
function keyRows(hotkeys = {}) {
  return Object.keys(KEY_LABELS).filter((k) => hotkeys[k]).map((k) => ({ keys: prettyKey(hotkeys[k]), label: KEY_LABELS[k] }));
}

const menuApi = { MENU, menuRows, prettyKey, keyRows };
if (typeof module !== 'undefined' && module.exports) module.exports = menuApi; else window.PetMenu = menuApi;
