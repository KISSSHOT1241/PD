// 行程生成流水线（阶段 2 骨架版）。
// 一天 = 五时段模板（上午/午餐/下午/晚餐/晚上），观光类候选进 上午/下午/晚上，
// 餐饮类候选进 午餐/晚餐；必去锚点不自动排入，进 Day1 锚点池由用户手动放置。
// TODO 阶段 2 正式版：把候选 + 偏好 + 锚点交给云服务 LLM 生成结构化 JSON，
//      本文件只替换 generateDraft 内部实现，页面与数据结构不变。

const amap = require('./amap');
const dayOps = require('./day-ops');
const { SLOT_TEMPLATE, buildDaySlots, SIGHT_SLOT_KEYS, FOOD_SLOT_KEYS, timeToMinutes } = require('./day-template');

const SIGHT_KEYWORDS = '景点|博物馆|公园|游乐场|古镇';
const FOOD_KEYWORDS = '美食|特色餐厅|小吃|名店';

const { ITEM_CATEGORIES, normalizeCategory } = require('./categories');
const { buildChangePrompt, generateChangeRecommendations } = require('./change-recommend');
const { DEMO_SIGHTS, DEMO_FOODS } = require('./demo-pois');

// 随机推荐类别（推荐页用）
const RECOMMEND_CATS = {
    food: { label: '美食', keywords: '美食|特色餐厅|小吃' },
    fun: { label: '娱乐', keywords: '娱乐|游乐场|公园|影院|KTV' },
    scenic: { label: '景点', keywords: '景点|公园|名胜|古迹|博物馆' },
};


// 随机推荐生成：阶段 2 接入云服务 LLM（结合上下文个性化推荐）；
// 当前以高德周边搜索 + 随机排序兜底，返回字段含名称/地址/坐标。
function generateRecommendations(params) {
    const cat = RECOMMEND_CATS[params.cat];
    if (!cat) {
        return Promise.resolve({ data: [], error: { code: 'BAD_CAT', message: '未知的推荐类别' } });
    }
    if (!params.origin) {
        return Promise.resolve({ data: [], error: { code: 'NO_ORIGIN', message: '请先安排一个有位置的行程项' } });
    }
    return amap.searchAround({
        location: params.origin.lng + ',' + params.origin.lat,
        keywords: cat.keywords,
        radius: 3000,
        offset: 12,
        page: 1,
    }).then(result => {
        if (result.error) {
            return result;
        }
        const options = (result.data || []).slice();
        for (let i = options.length - 1; i > 0; i -= 1) {
            const j = Math.floor(Math.random() * (i + 1));
            const temp = options[i];
            options[i] = options[j];
            options[j] = temp;
        }
        return { data: options.slice(0, 6), error: null };
    });
}


// 生成入口：返回 { data: itinerary, error, demo }
// demo = true 表示走的是本地演示草稿（未配置 Key 或搜索失败时的兜底）。
function generateDraft(trip) {
    const anchors = (trip.preference && trip.preference.anchors) || [];
    const startPoints = Array.isArray(trip.startPoints) ? trip.startPoints : [];

    return Promise.all([
        resolveAnchorEntries(anchors, trip.city),
        resolveStartEntries(startPoints, trip.city),
        amap.searchPlace({ keywords: SIGHT_KEYWORDS, city: trip.city, citylimit: true, offset: 25, page: 1 }),
        amap.searchPlace({ keywords: FOOD_KEYWORDS, city: trip.city, citylimit: true, offset: 15, page: 1 }),
    ]).then(results => {
        const anchorPois = results[0].filter(Boolean);
        // 带时间的必去地点：生成时自动排进 Day1 对应时段；没带时间的仍进 Day1 锚点池等用户手动放置
        const timedAnchors = anchorPois.filter(anchor => anchor.time);
        const poolAnchors = anchorPois.filter(anchor => !anchor.time);
        const startPois = results[1]; // 逐日出发点（短于天数时，后面的天沿用最后一个）
        const sightsResult = results[2];
        const foodsResult = results[3];

        const sights = sightsResult.data && sightsResult.data.length > 0 ? sightsResult.data : null;
        const foods = foodsResult.data && foodsResult.data.length > 0 ? foodsResult.data : null;
        const demo = !sights || !foods;
        const amapType = trip.preference && trip.preference.transport === 'driving' ? 1 : 3;

        const itinerary = [];
        const asyncTasks = [];

        for (let dayIndex = 0; dayIndex < trip.days; dayIndex += 1) {
            const day = {
                date: addDays(trip.startDate, dayIndex),
                start: null,
                anchorPool: dayIndex === 0
                    ? poolAnchors.map((poi, index) => ({
                        key: 'pool-' + dayIndex + '-' + index + '-' + poi.poiId,
                        poiId: poi.poiId,
                        name: poi.name,
                        address: poi.address || '',
                        location: poi.location,
                    }))
                    : [],
                slots: buildDaySlots(),
            };
            itinerary.push(day);

            fillSlots(day, sights || DEMO_SIGHTS, foods || DEMO_FOODS, demo);
            if (dayIndex === 0 && timedAnchors.length > 0) {
                placeTimedAnchors(day, timedAnchors);
            }
            asyncTasks.push(dayOps.refreshTransports(day, amapType));

            const startPoint = startPois.length === 0 ? null : startPois[Math.min(dayIndex, startPois.length - 1)];
            asyncTasks.push(attachStart(day, startPoint, amapType));
        }

        return Promise.all(asyncTasks).then(() => ({ data: itinerary, error: null, demo: demo }));
    });
}

// 自由设计入口：不搜景点、不自动排内容，每天只给三张空白时段卡（上午/午餐/下午），
// 出发点与必去池照常准备，其余完全复用一键生成的编辑/检查/确定流程。
function generateBlankDraft(trip) {
    const anchors = (trip.preference && trip.preference.anchors) || [];
    const startPoints = Array.isArray(trip.startPoints) ? trip.startPoints : [];

    return Promise.all([
        resolveAnchorEntries(anchors, trip.city),
        resolveStartEntries(startPoints, trip.city),
    ]).then(results => {
        const anchorPois = results[0].filter(Boolean);
        const startPois = results[1];
        const amapType = trip.preference && trip.preference.transport === 'driving' ? 1 : 3;
        const itinerary = [];
        const asyncTasks = [];

        for (let dayIndex = 0; dayIndex < trip.days; dayIndex += 1) {
            const day = {
                date: addDays(trip.startDate, dayIndex),
                start: null,
                anchorPool: dayIndex === 0
                    ? anchorPois.map((poi, index) => ({
                        key: 'pool-' + dayIndex + '-' + index + '-' + poi.poiId,
                        poiId: poi.poiId,
                        name: poi.name,
                        address: poi.address || '',
                        location: poi.location,
                    }))
                    : [],
                slots: buildBlankSlots(),
            };
            itinerary.push(day);

            const startPoint = startPois.length === 0 ? null : startPois[Math.min(dayIndex, startPois.length - 1)];
            asyncTasks.push(attachStart(day, startPoint, amapType));
        }

        return Promise.all(asyncTasks).then(() => ({ data: itinerary, error: null, demo: false }));
    });
}

// 三张空白时段卡：上午 / 午餐 / 下午，用模板默认时间，内容为空
function buildBlankSlots() {
    return SLOT_TEMPLATE.slice(0, 3).map(slot => ({
        slotKey: slot.key,
        startMin: slot.startMin,
        endMin: slot.endMin,
        locked: false,
        rest: null,
        item: null,
    }));
}

// 解析逐日出发点：创建页已选定真实 POI 的（带坐标）直接使用；纯文本按名称搜索一次。
// 返回数组与输入等长，空文本对应 null。
function resolveStartEntries(startPoints, city) {
    return Promise.all(startPoints.map((point, index) => {
        const startTime = point && typeof point === 'object' && /^([01]\d|2[0-3]):[0-5]\d$/.test(String(point.time || ''))
            ? String(point.time)
            : '';
        if (point && typeof point === 'object') {
            if (point.location && Number(point.location.lng) && Number(point.location.lat)) {
                return Promise.resolve({
                    poiId: point.poiId || 'start-' + index,
                    name: point.name,
                    type: '出发点',
                    address: point.address || '',
                    location: {
                        lng: Number(point.location.lng),
                        lat: Number(point.location.lat),
                    },
                    time: startTime,
                });
            }
            return resolvePoints([point.name || ''], city).then(resolved => withTime(resolved[0], startTime));
        }
        return resolvePoints([point || ''], city).then(resolved => withTime(resolved[0], startTime));
    }));
}

// 解析必去锚点：创建页已通过输入提示选定真实 POI 的（带坐标）直接使用；
// 旧数据纯文本的按名称搜索一次；搜不到用占位（位置未知，跳过转移时间）。
// 锚点可带 time（'HH:MM'，可选）：生成时按该时间自动排进 Day1 对应时段。
function resolveAnchorEntries(anchors, city) {
    return Promise.all(anchors.map((anchor, index) => {
        const anchorTime = anchor && typeof anchor === 'object' && /^([01]\d|2[0-3]):[0-5]\d$/.test(String(anchor.time || ''))
            ? String(anchor.time)
            : '';
        if (anchor && typeof anchor === 'object') {
            if (anchor.location && Number(anchor.location.lng) && Number(anchor.location.lat)) {
                return Promise.resolve({
                    poiId: anchor.poiId || 'anchor-' + index,
                    name: anchor.name,
                    type: '必去',
                    address: anchor.address || '',
                    location: {
                        lng: Number(anchor.location.lng),
                        lat: Number(anchor.location.lat),
                    },
                    time: anchorTime,
                });
            }
            return resolvePoints([anchor.name || ''], city).then(resolved => withTime(resolved[0], anchorTime));
        }
        // 兼容旧字符串数据
        return resolvePoints([anchor || ''], city).then(resolved => withTime(resolved[0], anchorTime));
    }));
}

function withTime(poi, time) {
    if (!poi) {
        return null;
    }
    return { ...poi, time: time || '' };
}

// 带时间的必去地点：自动放进 Day1 对应时段，并把该时段开始时间对齐到设定时间
// （时长保持原跨度；结束时间不越过下一个时段的开始，避免生成即冲突）
function placeTimedAnchors(day, anchors) {
    const slots = day.slots || [];
    if (slots.length === 0) {
        return;
    }
    anchors.forEach(anchor => {
        const minutes = timeToMinutes(anchor.time);
        if (minutes === null) {
            return;
        }
        // 1) 定位时段：时间落在某时段区间内就用它；否则取开始时间最接近的时段
        let target = null;
        for (let i = 0; i < slots.length; i += 1) {
            if (minutes >= slots[i].startMin && minutes <= slots[i].endMin) {
                target = slots[i];
                break;
            }
        }
        if (!target) {
            let bestDiff = Infinity;
            slots.forEach(slot => {
                const diff = Math.abs(slot.startMin - minutes);
                if (diff < bestDiff) {
                    bestDiff = diff;
                    target = slot;
                }
            });
        }
        if (!target) {
            return;
        }
        // 2) 时段时间对齐到锚点时间
        const span = Math.max(15, target.endMin - target.startMin);
        let end = Math.min(1440, minutes + span);
        slots.forEach(slot => {
            if (slot !== target && slot.startMin > minutes && slot.startMin < end) {
                end = slot.startMin;
            }
        });
        if (end <= minutes) {
            end = Math.min(1440, minutes + 15);
        }
        target.startMin = minutes;
        target.endMin = end;
        target.item = {
            poiId: anchor.poiId,
            name: anchor.name,
            type: normalizeCategory(anchor.type),
            location: {
                lng: anchor.location.lng,
                lat: anchor.location.lat,
                address: anchor.address || '',
            },
            cost: 0,
            note: '按你设定的时间 ' + anchor.time + ' 自动安排',
            aiEstimated: false,
            anchored: true,
            durationMin: 0,
            userDurationMin: 0,
            transportToNext: { mode: '', minutes: 0 },
        };
    });
}

// 把地点文本解析成 POI：空文本跳过；搜索取第一个结果；搜不到时用占位（位置未知，跳过转移时间）。
// 返回数组与输入等长，空文本对应 null。
function resolvePoints(texts, city) {
    let chain = Promise.resolve([]);
    texts.forEach((text, index) => {
        chain = chain.then(resolved => {
            if (!text || typeof text !== 'string' || text.trim() === '') {
                resolved.push(null);
                return resolved;
            }
            return amap.searchPlace({
                keywords: text,
                city: city,
                citylimit: true,
                offset: 5,
                page: 1,
            }).then(result => {
                if (!result.error && result.data && result.data.length > 0) {
                    const poi = result.data[0];
                    resolved.push({
                        poiId: poi.poiId || 'point-' + index,
                        name: poi.name,
                        type: (poi.type || '').split(';')[0] || '地点',
                        address: poi.address || '',
                        location: poi.location,
                    });
                } else {
                    resolved.push({
                        poiId: 'point-' + index,
                        name: text,
                        type: '地点',
                        address: '地点待确认',
                        location: { lng: 0, lat: 0 },
                    });
                }
                return resolved;
            });
        });
    });
    return chain;
}

// 填充一天的时段：观光类槽位用 sights 池，餐饮槽位用 foods 池，避免重复。
function fillSlots(day, sights, foods, demo) {
    const used = {};
    const sightCursor = { index: 0 };
    const foodCursor = { index: 0 };

    day.slots.forEach(slot => {
        const isFoodSlot = FOOD_SLOT_KEYS.indexOf(slot.slotKey) !== -1;
        const pool = isFoodSlot ? foods : sights;
        const cursor = isFoodSlot ? foodCursor : sightCursor;
        const candidate = pickNext(pool, cursor, used);
        if (!candidate) {
            return;
        }
        used[candidate.poiId] = true;
        slot.item = toItem(candidate, demo);
        // AI 建议时长取具体数值：区间取（最大+最小）÷2；无区间时餐饮 60 / 观光 120 兜底
        // 阶段 2 提示词要求 LLM 返回 durationRange: {min, max}（分钟）或具体 durationMin
        let duration = 0;
        if (candidate.durationRange && Number(candidate.durationRange.min) > 0 && Number(candidate.durationRange.max) >= Number(candidate.durationRange.min)) {
            duration = Math.round((Number(candidate.durationRange.min) + Number(candidate.durationRange.max)) / 2);
        } else if (candidate.durationMin > 0) {
            duration = Number(candidate.durationMin);
        } else {
            duration = isFoodSlot ? 60 : 120;
        }
        slot.item.durationMin = duration;
    });
}

function pickNext(pool, cursor, used) {
    if (!pool || pool.length === 0) {
        return null;
    }
    for (let offset = 0; offset < pool.length; offset += 1) {
        const index = (cursor.index + offset) % pool.length;
        const candidate = pool[index];
        if (!used[candidate.poiId]) {
            cursor.index = index + 1;
            return candidate;
        }
    }
    // 池子用尽则从头轮转（多天行程候选不够时）
    const fallback = pool[cursor.index % pool.length] || pool[0];
    cursor.index += 1;
    return fallback;
}

function toItem(candidate, aiEstimated) {
    return {
        poiId: candidate.poiId,
        name: candidate.name,
        type: normalizeCategory(candidate.type),
        location: {
            lng: candidate.location.lng,
            lat: candidate.location.lat,
            address: candidate.address || '',
        },
        cost: 0,
        note: 'AI 生成建议，可随时调整',
        aiEstimated: Boolean(aiEstimated),
        anchored: false,
        durationMin: 0,
        userDurationMin: 0,
        transportToNext: { mode: '', minutes: 0 },
    };
}

// 给某一天挂上出发点信息：有位置时算到第一站的耗时，没有位置则只记名称。
function attachStart(day, startPoint, amapType) {
    if (!startPoint) {
        return Promise.resolve();
    }
    day.start = {
        name: startPoint.name,
        address: startPoint.address || '',
        location: startPoint.location,
        time: startPoint.time || '',
        toFirstMinutes: 0,
    };
    return dayOps.refreshStartToFirst(day, amapType);
}

function addDays(dateText, days) {
    const base = new Date(String(dateText || '').replace(/-/g, '/'));
    if (Number.isNaN(base.getTime())) {
        return '';
    }
    base.setDate(base.getDate() + days);
    const pad = value => (value < 10 ? '0' + String(value) : String(value));
    return String(base.getFullYear()) + '-' + pad(base.getMonth() + 1) + '-' + pad(base.getDate());
}

module.exports = {
    generateDraft,
    generateBlankDraft,
    generateRecommendations,
    generateChangeRecommendations,
    RECOMMEND_CATS,
    ITEM_CATEGORIES,
    normalizeCategory,
};
