// 一日五时段模板与时间工具：上午 / 午餐 / 下午 / 晚餐 / 晚上。
// 时段时间统一用「分钟数」（0~1440）存储，展示时转 HH:MM。

const SLOT_TEMPLATE = [
    { key: 'morning', label: '上午', startMin: 540, endMin: 660 },      // 09:00-11:00
    { key: 'lunch', label: '午餐', startMin: 720, endMin: 780 },       // 12:00-13:00
    { key: 'afternoon', label: '下午', startMin: 840, endMin: 1020 },  // 14:00-17:00
    { key: 'dinner', label: '晚餐', startMin: 1080, endMin: 1140 },    // 18:00-19:00
    { key: 'night', label: '晚上', startMin: 1170, endMin: 1290 },     // 19:30-21:30
];

const SIGHT_SLOT_KEYS = ['morning', 'afternoon', 'night'];
const FOOD_SLOT_KEYS = ['lunch', 'dinner'];

function buildDaySlots() {
    return SLOT_TEMPLATE.map(slot => ({
        slotKey: slot.key,
        startMin: slot.startMin,
        endMin: slot.endMin,
        locked: false,
        rest: null,
        item: null,
    }));
}

function minutesToText(min) {
    const value = Number(min);
    if (!Number.isFinite(value) || value < 0 || value > 1440) {
        return '--:--';
    }
    const pad = v => (v < 10 ? '0' + String(v) : String(v));
    return pad(Math.floor(value / 60)) + ':' + pad(value % 60);
}

// 'HH:MM' → 分钟数；非法返回 null
function timeToMinutes(text) {
    const parts = String(text || '').split(':');
    if (parts.length !== 2) {
        return null;
    }
    const hours = parseInt(parts[0], 10);
    const minutes = parseInt(parts[1], 10);
    if (!Number.isFinite(hours) || !Number.isFinite(minutes) || hours < 0 || hours > 24 || minutes < 0 || minutes > 59) {
        return null;
    }
    return hours * 60 + minutes;
}

// 分钟 → 「X 小时」/「X 小时 Y 分」/「Y 分钟」
function formatDuration(minutes) {
    const value = Number(minutes);
    if (!Number.isFinite(value) || value <= 0) {
        return '0 分钟';
    }
    const hours = Math.floor(value / 60);
    const mins = value % 60;
    if (hours === 0) {
        return mins + ' 分钟';
    }
    if (mins === 0) {
        return hours + ' 小时';
    }
    return hours + ' 小时 ' + mins + ' 分';
}

module.exports = {
    SLOT_TEMPLATE,
    SIGHT_SLOT_KEYS,
    FOOD_SLOT_KEYS,
    buildDaySlots,
    minutesToText,
    timeToMinutes,
    formatDuration,
};
