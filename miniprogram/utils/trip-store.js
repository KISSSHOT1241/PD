// 行程本地存储层（静态版）：wx.storage 单 key 存储，结构预留云端迁移。
// 上云时只需把本文件换成 cloud-service 的 createTableAccess 实现，
// 页面调用的 list/create/update/remove/get 签名保持不变。

const { ITEM_CATEGORIES, normalizeCategory } = require('./categories');

const STORAGE_KEY = 'perfectdate-trips';

const INVALID_ID_ERROR = { code: 'INVALID_ID', message: '行程 id 无效' };
const NOT_FOUND_ERROR = { code: 'NOT_FOUND_OR_FORBIDDEN', message: '行程不存在或已被删除' };
const INVALID_PAYLOAD_ERROR = { code: 'INVALID_PAYLOAD', message: '缺少必填信息' };
const CLIENT_EXCEPTION = message => ({ code: 'CLIENT_EXCEPTION', message: message || '本地存储读写异常' });

let idCounter = 0;

function createTripStore() {
    return {
        list() {
            return safely(() => ({ data: readTrips(), error: null }));
        },

        get(id) {
            if (isInvalidId(id)) {
                return Promise.resolve({ data: null, error: INVALID_ID_ERROR });
            }
            return safely(() => {
                const trip = readTrips().find(item => item.id === String(id));
                return trip ? { data: trip, error: null } : { data: null, error: NOT_FOUND_ERROR };
            });
        },

        create(payload) {
            return safely(() => {
                const source = isPlainObject(payload) ? payload : {};
                const city = normalizeText(source.city);
                if (city === '') {
                    return { data: null, error: INVALID_PAYLOAD_ERROR };
                }

                const now = Date.now();
                const days = clampInt(source.days, 1, 30, 1);
                const trip = {
                    id: createId(now),
                    title: normalizeText(source.title) || city + ' · ' + days + '日游',
                    city: city,
                    cityCode: normalizeText(source.cityCode),
                    startDate: normalizeText(source.startDate),
                    endDate: normalizeText(source.endDate),
                    days: days,
                    startPoints: sanitizePoints(source.startPoints),
                    days: days,
                    preference: {
                        styles: Array.isArray(source.styles) ? source.styles.slice(0, 8) : [],
                        anchors: sanitizeAnchors(source.anchors),
                        transport: source.transport === 'driving' ? 'driving' : 'transit',
                        pace: source.pace === 'tight' ? 'tight' : 'easy',
                    },
                    status: 'empty', // empty: 未生成 / drafting: 生成中 / ready / error
                    confirmed: false, // 用户点「确定行程」后才置 true；冻结（执行前 3 小时锁定）只在已确认的行程生效
                    draft: Boolean(source.draft), // true = 创建流程中的临时草稿（未点确定行程）：首页不显示，退出即删
                    freeDesign: Boolean(source.freeDesign), // true = 自由设计（三张空白时段卡），false = 一键生成
                    itinerary: [],
                    createdAt: now,
                    updatedAt: now,
                };

                const trips = readTrips();
                trips.unshift(trip);
                writeTrips(trips);
                return { data: trip, error: null };
            });
        },

        update(id, patch) {
            if (isInvalidId(id)) {
                return Promise.resolve({ data: null, error: INVALID_ID_ERROR });
            }
            return safely(() => {
                const source = isPlainObject(patch) ? patch : {};
                const trips = readTrips();
                const index = trips.findIndex(item => item.id === String(id));
                if (index === -1) {
                    return { data: null, error: NOT_FOUND_ERROR };
                }

                const current = trips[index];
                const next = {
                    ...current,
                    updatedAt: Date.now(),
                };
                if (Object.prototype.hasOwnProperty.call(source, 'title') && normalizeText(source.title) !== '') {
                    next.title = normalizeText(source.title);
                }
                if (Object.prototype.hasOwnProperty.call(source, 'status')) {
                    next.status = ['empty', 'drafting', 'ready', 'error'].indexOf(source.status) === -1 ? current.status : source.status;
                }
                if (Object.prototype.hasOwnProperty.call(source, 'itinerary')) {
                    next.itinerary = Array.isArray(source.itinerary) ? sanitizeItinerary(source.itinerary) : [];
                }
                if (Object.prototype.hasOwnProperty.call(source, 'days')) {
                    next.days = clampInt(source.days, 1, 30, current.days);
                }
                if (Object.prototype.hasOwnProperty.call(source, 'confirmed')) {
                    next.confirmed = Boolean(source.confirmed);
                }
                if (Object.prototype.hasOwnProperty.call(source, 'draft')) {
                    next.draft = Boolean(source.draft);
                }
                if (Object.prototype.hasOwnProperty.call(source, 'freeDesign')) {
                    next.freeDesign = Boolean(source.freeDesign);
                }

                trips[index] = next;
                writeTrips(trips);
                return { data: next, error: null };
            });
        },

        remove(id) {
            if (isInvalidId(id)) {
                return Promise.resolve({ data: null, error: INVALID_ID_ERROR });
            }
            return safely(() => {
                const trips = readTrips();
                const filtered = trips.filter(item => item.id !== String(id));
                if (filtered.length === trips.length) {
                    return { data: null, error: NOT_FOUND_ERROR };
                }
                writeTrips(filtered);
                return { data: { removed: 1 }, error: null };
            });
        },
    };
}

// ---------- 内部工具 ----------

function safely(executor) {
    return Promise.resolve()
        .then(executor)
        .catch(error => ({ data: null, error: CLIENT_EXCEPTION(error && error.message) }));
}

function readTrips() {
    const value = wx.getStorageSync(STORAGE_KEY);
    if (!Array.isArray(value)) {
        return [];
    }
    return value
        .filter(isStoredTrip)
        .sort((left, right) => right.updatedAt - left.updatedAt);
}

function writeTrips(trips) {
    wx.setStorageSync(STORAGE_KEY, trips);
}

function isStoredTrip(item) {
    return item !== null
        && typeof item === 'object'
        && typeof item.id === 'string'
        && typeof item.city === 'string'
        && Array.isArray(item.itinerary)
        && typeof item.createdAt === 'number';
}

function sanitizeItinerary(days) {
    return days.map(day => ({
        date: normalizeText(day && day.date),
        start: day && isPlainObject(day.start)
            ? {
                name: normalizeText(day.start.name),
                address: normalizeText(day.start.address),
                location: isPlainObject(day.start.location)
                    ? { lng: Number(day.start.location.lng) || 0, lat: Number(day.start.location.lat) || 0 }
                    : { lng: 0, lat: 0 },
                toFirstMinutes: clampInt(day.start.toFirstMinutes, 0, 600, 0),
                time: normalizeTimeText(day.start.time),
            }
            : null,
        anchorPool: sanitizeAnchorPool(day && day.anchorPool),
        slots: sanitizeSlots(day && day.slots),
    }));
}

function sanitizeAnchorPool(pool) {
    if (!Array.isArray(pool)) {
        return [];
    }
    const cleaned = [];
    pool.forEach((anchor, index) => {
        const name = normalizeText(anchor && anchor.name);
        if (name === '') {
            return;
        }
        cleaned.push({
            key: normalizeText(anchor && anchor.key) || 'pool-' + index + '-' + name,
            poiId: normalizeText(anchor && anchor.poiId),
            name: name,
            address: normalizeText(anchor && anchor.address),
            location: isPlainObject(anchor && anchor.location)
                ? { lng: Number(anchor.location.lng) || 0, lat: Number(anchor.location.lat) || 0 }
                : { lng: 0, lat: 0 },
        });
    });
    return cleaned.slice(0, 6);
}

// 出发点列表（逐日）：POI 对象或纯文本，纯文本生成时按名称搜索
function sanitizePoints(points) {
    if (!Array.isArray(points)) {
        return [];
    }
    const cleaned = [];
    points.forEach(point => {
        if (typeof point === 'string') {
            const name = normalizeText(point);
            if (name !== '') {
                cleaned.push({ poiId: '', name: name, address: '', location: { lng: 0, lat: 0 }, time: '' });
            }
            return;
        }
        if (point && typeof point === 'object' && normalizeText(point.name) !== '') {
            cleaned.push({
                poiId: normalizeText(point.poiId),
                name: normalizeText(point.name),
                address: normalizeText(point.address),
                location: {
                    lng: Number(point.location && point.location.lng) || 0,
                    lat: Number(point.location && point.location.lat) || 0,
                },
                time: normalizeTimeText(point.time),
            });
        }
    });
    return cleaned.slice(0, 30);
}

function sanitizeSlots(slots) {
    if (!Array.isArray(slots)) {
        return [];
    }
    return slots.map(slot => {
        const startMin = clampInt(slot && slot.startMin, 0, 1440, 540);
        let endMin = clampInt(slot && slot.endMin, 0, 1440, 660);
        if (endMin <= startMin) {
            endMin = Math.min(1440, startMin + 60);
        }
        return {
            slotKey: normalizeText(slot && slot.slotKey) || 'morning',
            startMin: startMin,
            endMin: endMin,
            locked: Boolean(slot && slot.locked),
            // 字段类型（空时段由「新时段」弹层选择，仅三类）
            category: ITEM_CATEGORIES.indexOf(normalizeText(slot && slot.category)) !== -1 ? normalizeText(slot.category) : '',
            // 通行方案（属于间隔，不属于内容）：用户选的路线优先于测量默认值
            transport: slot && isPlainObject(slot.transport)
                ? {
                    mode: normalizeText(slot.transport.mode) || 'driving',
                    minutes: clampInt(slot.transport.minutes, 0, 600, 0),
                    label: normalizeText(slot.transport.label),
                    fromUser: Boolean(slot.transport.fromUser),
                }
                : null,
            rest: slot && isPlainObject(slot.rest)
                ? {
                    startMin: clampInt(slot.rest.startMin, 0, 1440, 0),
                    endMin: clampInt(slot.rest.endMin, 0, 1440, 0),
                }
                : null,
            item: slot && isPlainObject(slot.item) ? sanitizeItem(slot.item) : null,
        };
    });
}

function sanitizeItem(item) {
    return {
        poiId: normalizeText(item && item.poiId),
        name: normalizeText(item && item.name) || '未命名行程项',
        type: normalizeCategory(item && item.type),
        location: item && isPlainObject(item.location)
            ? { lng: Number(item.location.lng) || 0, lat: Number(item.location.lat) || 0, address: normalizeText(item.location.address) }
            : { lng: 0, lat: 0, address: '' },
        durationMin: clampInt(item && item.durationMin, 0, 1440, 0), // AI 建议时长，0 = 未知
        userDurationMin: clampInt(item && item.userDurationMin, 0, 1440, 0), // 用户定的持续时长，>0 时以此为准
        cost: Number(item && item.cost) || 0,
        note: normalizeText(item && item.note),
        aiEstimated: Boolean(item && item.aiEstimated),
        anchored: Boolean(item && item.anchored),
        transportToNext: item && isPlainObject(item.transportToNext)
            ? { mode: normalizeText(item.transportToNext.mode), minutes: clampInt(item.transportToNext.minutes, 0, 600, 0) }
            : { mode: '', minutes: 0 },
    };
}

function sanitizeAnchors(anchors) {
    if (!Array.isArray(anchors)) {
        return [];
    }
    const cleaned = [];
    anchors.forEach(anchor => {
        if (typeof anchor === 'string') {
            // 兼容旧数据：纯文本锚点（无坐标，生成时按名称搜索）
            const name = normalizeText(anchor);
            if (name !== '') {
                cleaned.push({ poiId: '', name: name, address: '', location: { lng: 0, lat: 0 }, time: '' });
            }
            return;
        }
        if (anchor && typeof anchor === 'object' && normalizeText(anchor.name) !== '') {
            cleaned.push({
                poiId: normalizeText(anchor.poiId),
                name: normalizeText(anchor.name),
                address: normalizeText(anchor.address),
                location: {
                    lng: Number(anchor.location && anchor.location.lng) || 0,
                    lat: Number(anchor.location && anchor.location.lat) || 0,
                },
                time: normalizeTimeText(anchor.time),
            });
        }
    });
    return cleaned.slice(0, 5);
}

// 'HH:MM' 合法则保留，否则置空
function normalizeTimeText(value) {
    const text = normalizeText(value);
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : '';
}

function normalizeText(value) {
    return typeof value === 'string' ? value.trim() : '';
}

function clampInt(value, min, max, fallback) {
    const parsed = parseInt(value, 10);
    if (!Number.isFinite(parsed)) {
        return fallback;
    }
    return Math.min(max, Math.max(min, parsed));
}

function isInvalidId(id) {
    return typeof id !== 'string' || id.trim() === '';
}

function isPlainObject(value) {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function createId(timestamp) {
    idCounter = (idCounter + 1) % 1000000;
    return String(timestamp) + '-' + String(idCounter);
}

module.exports = {
    createTripStore,
};
