// 天气：Open-Meteo（不用 key）。拼网址、解析、天气代码→中文和小图标、快下雨了没、今天的小结。纯函数，方便测试。
'use strict';

function buildUrl(lat, lon, tz = 'America/Los_Angeles') {
  const q = [
    `latitude=${Number(lat).toFixed(2)}`, `longitude=${Number(lon).toFixed(2)}`,
    'current=temperature_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,is_day',
    'hourly=temperature_2m,precipitation_probability,weather_code',
    'daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset,weather_code',
    `timezone=${encodeURIComponent(tz)}`, 'forecast_days=2',
  ];
  return 'https://api.open-meteo.com/v1/forecast?' + q.join('&');
}

// WMO 天气代码
function codeInfo(code, isDay = 1) {
  const c = Number(code);
  if (c === 0) return { text: '晴', emoji: isDay ? '☀️' : '🌙', kind: 'clear' };
  if (c === 1) return { text: '晴间多云', emoji: isDay ? '🌤️' : '🌙', kind: 'clear' };
  if (c === 2) return { text: '多云', emoji: '⛅', kind: 'cloud' };
  if (c === 3) return { text: '阴', emoji: '☁️', kind: 'cloud' };
  if (c === 45 || c === 48) return { text: '有雾', emoji: '🌫️', kind: 'fog' };
  if (c >= 51 && c <= 57) return { text: '毛毛雨', emoji: '🌦️', kind: 'rain' };
  if (c === 61 || c === 80) return { text: '小雨', emoji: '🌧️', kind: 'rain' };
  if (c === 63 || c === 81) return { text: '中雨', emoji: '🌧️', kind: 'rain' };
  if (c === 65 || c === 82) return { text: '大雨', emoji: '🌧️', kind: 'rain' };
  if (c === 66 || c === 67) return { text: '冻雨', emoji: '🌧️', kind: 'rain' };
  if (c === 71 || c === 85) return { text: '小雪', emoji: '🌨️', kind: 'snow' };
  if (c === 73) return { text: '中雪', emoji: '🌨️', kind: 'snow' };
  if (c === 75 || c === 86) return { text: '大雪', emoji: '❄️', kind: 'snow' };
  if (c === 77) return { text: '米雪', emoji: '🌨️', kind: 'snow' };
  if (c >= 95 && c <= 99) return { text: '雷雨', emoji: '⛈️', kind: 'rain' };
  return { text: '天气未知', emoji: '🌡️', kind: 'cloud' };
}
const wet = (kind) => kind === 'rain' || kind === 'snow';
const r0 = (x) => Math.round(Number(x));
const localDate = (s) => new Date(s); // Open-Meteo 给的是当地时间 "2026-12-09T15:00"（和电脑同一时区）

function parse(j) {
  const cur = j.current || {};
  const ci = codeInfo(cur.weather_code, cur.is_day);
  const d = j.daily || {}, h = j.hourly || {};
  const days = (d.time || []).map((t, i) => ({
    date: t, max: d.temperature_2m_max[i], min: d.temperature_2m_min[i], rainMax: d.precipitation_probability_max[i],
    sunrise: (d.sunrise[i] || '').slice(11, 16), sunset: (d.sunset[i] || '').slice(11, 16), code: d.weather_code[i],
  }));
  const hours = (h.time || []).map((t, i) => ({ time: t, temp: h.temperature_2m[i], pop: h.precipitation_probability[i], code: h.weather_code[i] }));
  return {
    now: { time: cur.time, temp: cur.temperature_2m, feels: cur.apparent_temperature, precip: cur.precipitation, wind: cur.wind_speed_10m,
      code: cur.weather_code, isDay: cur.is_day, text: ci.text, emoji: ci.emoji, kind: ci.kind },
    days, hours,
  };
}

const hourWet = (x) => wet(codeInfo(x.code).kind) || (x.pop != null && x.pop >= 70);
const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function today(w, now) { const k = dateKey(now); return w.days.find((x) => x.date === k) || w.days[0]; }
function hoursOn(w, now) { const k = dateKey(now); return w.hours.filter((x) => x.time.startsWith(k)); }

// 一天分成上午 / 下午 / 晚上，各自最大降水概率
function parts(w, now) {
  const hs = hoursOn(w, now);
  const pick = (a, b) => hs.filter((x) => { const hh = +x.time.slice(11, 13); return hh >= a && hh < b; });
  const one = (a, b) => { const xs = pick(a, b); return xs.length ? Math.max(...xs.map((x) => x.pop || 0)) : null; };
  return { morning: one(6, 12), afternoon: one(12, 18), evening: one(18, 24) };
}

// 现在之后今天第一个要下雨（雪）的钟点
function nextWet(w, now, untilHour = 24) {
  const hs = hoursOn(w, now).filter((x) => localDate(x.time) > new Date(+now - 3600000) && +x.time.slice(11, 13) < untilHour);
  return hs.find(hourWet) || null;
}

// 一小时内开始下雨 / 下雪（现在没在下）→ { kind, at }
function rainSoon(w, now) {
  if (!w || wet(w.now.kind) || (w.now.precip || 0) > 0) return null;
  const end = +now + 3600000;
  const h = w.hours.find((x) => { const t = +localDate(x.time); return t > +now && t <= end && hourWet(x); });
  if (!h) return null;
  return { kind: codeInfo(h.code).kind === 'snow' ? 'snow' : 'rain', at: h.time };
}

const hourCn = (s) => { const h = +s.slice(11, 13); return h === 0 ? '半夜 12 点' : h < 12 ? `上午 ${h} 点` : h === 12 ? '中午 12 点' : h < 18 ? `下午 ${h - 12} 点` : `晚上 ${h - 12} 点`; };

// 一句话小结："下午 3 点后有雨，最高 9°"
function summary(w, now) {
  const t = today(w, now);
  const nw = wet(w.now.kind) ? null : nextWet(w, now);
  const rain = wet(w.now.kind) ? `现在${w.now.text}` : nw ? `${hourCn(nw.time)}后有${codeInfo(nw.code).kind === 'snow' ? '雪' : '雨'}` : '今天不太会下雨';
  return `${rain}，最高 ${r0(t.max)}°`;
}

// 给小绒的一行（放在聊天前缀和陪练提示里）
function contextLine(w, now, city = '') {
  if (!w) return '';
  const t = today(w, now);
  return `${city}天气：${w.now.text} ${r0(w.now.temp)}°（体感 ${r0(w.now.feels)}°），今天 ${r0(t.min)}–${r0(t.max)}°，${summary(w, now)}`;
}

// 晚上第一次跳出来时加的一句
function eveningLine(w, now) {
  if (!w) return '';
  const temp = `今晚 ${r0(w.now.temp)}° 左右`;
  if (wet(w.now.kind)) return `${temp}，外面在${w.now.text}，别出门啦～`;
  const later = nextWet(w, now);
  if (later) return `${temp}，晚点会下${codeInfo(later.code).kind === 'snow' ? '雪' : '雨'}哦～`;
  return w.now.temp < 5 ? `${temp}，有点冷，多穿点～` : `${temp}，不下雨～`;
}

function rainSoonLine(kind) { return kind === 'snow' ? '外面快下雪啦，窗关好了吗？' : '外面要下雨啦，窗关好了吗？'; }

// plan/weather/today.md
function todayMd(w, now, city = '') {
  const t = today(w, now), p = parts(w, now);
  const pct = (x) => (x == null ? '—' : x + '%');
  return [
    `# ${city}今天的天气（${dateKey(now)}，${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')} 更新）`,
    '',
    `- 现在：${w.now.emoji} ${w.now.text} ${r0(w.now.temp)}°，体感 ${r0(w.now.feels)}°，风 ${r0(w.now.wind)} km/h`,
    `- 最高 / 最低：${r0(t.max)}° / ${r0(t.min)}°`,
    `- 下雨概率：上午 ${pct(p.morning)}，下午 ${pct(p.afternoon)}，晚上 ${pct(p.evening)}`,
    `- 日出 / 日落：${t.sunrise} / ${t.sunset}`,
    `- 一句话：${summary(w, now)}`,
    '',
  ].join('\n');
}

// 每次拉取记一行（plan/weather/YYYY-MM-DD.jsonl）
function logLine(w, now) {
  const t = today(w, now), p = parts(w, now);
  return JSON.stringify({ t: now.toISOString(), temp: w.now.temp, feels: w.now.feels, code: w.now.code, text: w.now.text,
    max: t.max, min: t.min, rain: [p.morning, p.afternoon, p.evening], summary: summary(w, now) }) + '\n';
}

// 场景挑图用的标签
function tags(w) {
  if (!w) return [];
  const out = [];
  if (w.now.kind === 'rain') out.push('rain');
  if (w.now.kind === 'snow') out.push('snow');
  if (w.now.temp < 2) out.push('cold');
  return out;
}

module.exports = { buildUrl, codeInfo, parse, parts, nextWet, rainSoon, summary, contextLine, eveningLine, rainSoonLine, todayMd, logLine, tags, dateKey };
