// 一日行程的合理性检查与顺路优化。

// 优化只重排未锁定时段的内容；锁定时段原地不动。

const amap = require('./amap');
const { SLOT_TEMPLATE, minutesToText } = require('./day-template');

// 11:00 之后的休息计入间隔/通行时间计算（11:00 前的休息视为游玩途中的休息，不占用转场时间）
const REST_TRANSPORT_THRESHOLD = 660; // 11:00

// 某时段里落在 11:00 之后的休息分钟数
function restAfterEleven(slot) {
    if (!slot || !slot.rest) {
        return 0;
    }
    const start = Math.max(Number(slot.rest.startMin) || 0, REST_TRANSPORT_THRESHOLD);
    const end = Number(slot.rest.endMin) || 0;
    return Math.max(0, end - start);
}

// 相邻时段的有效间隔：下一时段开始 - 上一时段结束 - 上一时段 11:00 之后的休息时长
function effectiveGap(from, to) {
    if (!from || !to) {
        return 0;
    }
    return (to.startMin - from.endMin) - restAfterEleven(from);
}

// 生效时长：用户定的持续时长优先，其次 AI 建议时长，都无则 0
function effectiveDuration(item) {
    if (!item) {
        return 0;
    }
    if (item.userDurationMin > 0) {
        return item.userDurationMin;
    }
    return item.durationMin > 0 ? item.durationMin : 0;
}

const SLOT_LABELS = {};
SLOT_TEMPLATE.forEach(slot => {
    SLOT_LABELS[slot.key] = slot.label;
});

// 距计划执行（当天首个时段开始）不足 3 小时 → 当天锁定修改，仅可删除
function isDayFrozen(day, trip) {
    // 锁定只在「确定行程」之后生效：草稿阶段不冻结
    if (!trip || trip.confirmed !== true) {
        return false;
    }
    if (!day || !day.date || !day.slots || day.slots.length === 0) {
        return false;
    }
    const firstStart = day.slots.reduce((min, slot) => Math.min(min, slot.startMin), 1440);
    const parts = String(day.date).split('-');
    if (parts.length !== 3) {
        return false;
    }
    const exec = new Date(
        Number(parts[0]),
        Number(parts[1]) - 1,
        Number(parts[2]),
        Math.floor(firstStart / 60),
        firstStart % 60
    );
    if (Number.isNaN(exec.getTime())) {
        return false;
    }
    return Date.now() >= exec.getTime() - 3 * 3600 * 1000;
}

// 出发点 → 当天第一站 通行时间刷新（写入 day.start.toFirstMinutes）
function refreshStartToFirst(day, amapType) {
    if (!day || !day.start || !day.start.location || !day.start.location.lng) {
        return Promise.resolve();
    }
    const first = filledSlots(day).filter(slot => slot.item.location.lng)[0];
    if (!first) {
        day.start.toFirstMinutes = 0;
        return Promise.resolve();
    }
    return amap.measureDistance({
        origins: day.start.location.lng + ',' + day.start.location.lat,
        destination: first.item.location.lng + ',' + first.item.location.lat,
        type: amapType === 3 ? 3 : 1,
    }).then(result => {
        day.start.toFirstMinutes = result.error || !result.data ? 0 : result.data.minutes;
    });
}

// 合理性检查：返回 Promise<warnings[]>
// 1) 任意相邻时段（无论是否已填内容）不允许时间重叠：上一时段结束前，下一时段不能开始
// 2) 通行判定：冲突=间隔 < 通行时间；缓冲提醒=间隔-通行 < 10 分钟（仅宽松慢逛）
// warning: { level: 'overlap'|'tight', text }
function validateDay(day, amapType, pace) {
    const slots = (day.slots || []).slice().sort((left, right) => left.startMin - right.startMin);
    const warnings = [];

    // 重叠检查：对所有相邻时段生效
    for (let i = 0; i < slots.length - 1; i += 1) {
        const current = slots[i];
        const next = slots[i + 1];
        if (current.endMin > next.startMin) {
            warnings.push({
                level: 'overlap',
                text: slotName(current) + '（' + minutesToText(current.startMin) + '-' + minutesToText(current.endMin) +
                    '）与 ' + slotName(next) + '（' + minutesToText(next.startMin) + '-' + minutesToText(next.endMin) +
                    '）时间重叠，下一时段不能在上一时段结束前开始',
            });
        }
    }

    const filled = slots.filter(slot => slot.item);

    // 通行时间检查：只报时间冲突（间隔 < 通行）与宽松慢逛下的缓冲提醒；
    // 时长类报警已移除，内容与时段的视觉差异由卡片徽标承担
    let chain = Promise.resolve();
    for (let i = 0; i < filled.length - 1; i += 1) {
        const current = filled[i];
        const next = filled[i + 1];
        const rawGap = next.startMin - current.endMin;
        if (rawGap < 0) {
            continue; // 时段本身重叠已在上面报告
        }
        const gap = effectiveGap(current, next);
        const restDeduct = restAfterEleven(current);

        // 11:00 后的休息把有效间隔扣成负数：即使没有通行方案，也要报「没有转场时间」
        if (gap < 0) {
            if (current.transport && current.transport.minutes > 0) {
                pushTransportWarnings(warnings, current, next, gap, current.transport.minutes, false, restDeduct);
            } else {
                warnings.push({
                    level: 'tight',
                    text: '「' + current.item.name + '」→「' + next.item.name + '」有效间隔 ' + gap +
                        ' 分钟（已扣除 11:00 后的休息 ' + restDeduct + ' 分钟），没有转场时间，需调整休息或时段',
                });
            }
            continue;
        }

        if (!current.item.location.lng || !next.item.location.lng) {
            continue;
        }

        // 已有通行方案（用户手选或测量缓存）直接用；否则现测
        if (current.transport && current.transport.minutes > 0) {
            pushTransportWarnings(warnings, current, next, gap, current.transport.minutes, false, restDeduct);
            continue;
        }

        chain = chain.then(() => amap.measureDistance({
            origins: current.item.location.lng + ',' + current.item.location.lat,
            destination: next.item.location.lng + ',' + next.item.location.lat,
            type: amapType === 3 ? 3 : 1,
        }).then(result => {
            if (result.error || !result.data) {
                return;
            }
            pushTransportWarnings(warnings, current, next, gap, result.data.minutes, true, restDeduct);
        }));
    }

    return chain.then(() => warnings);
}

// 通行间隔判定：冲突（间隔 < 通行，对应冒红）全模式提醒；
// 缓冲提醒（间隔 - 通行 < 10 分钟）仅宽松慢逛模式
function pushTransportWarnings(warnings, current, next, gap, minutes, measured, restDeduct) {
    const pair = '「' + current.item.name + '」→「' + next.item.name + '」';
    const restNote = restDeduct > 0 ? '（已扣除 11:00 后的休息 ' + restDeduct + ' 分钟）' : '';
    if (gap < minutes) {
        warnings.push({
            level: 'tight',
            text: pair + '时间冲突：有效间隔 ' + gap + ' 分钟' + restNote + '，通行约 ' + minutes + ' 分钟' + (measured ? '（高德预估）' : ''),
        });
        return;
    }
    const slack = gap - minutes;
    if (slack < 10) {
        warnings.push({
            level: 'tight',
            text: pair + '有效间隔 ' + gap + ' 分钟' + restNote + '，通行约 ' + minutes + ' 分钟，建议多留出 10 分钟（宽松慢逛）',
        });
    }
}

function slotName(slot) {
    if (slot.item && slot.item.name) {
        return '「' + slot.item.name + '」';
    }
    return (SLOT_LABELS[slot.slotKey] || '时段') + '时段';
}

// 相邻已填时段之间的通行方案重算（写入 slot.transport；不覆盖用户手选的方案）。
function refreshTransports(day, amapType) {
    const type = amapType === 3 ? 3 : 1;
    const filled = filledSlots(day);

    let chain = Promise.resolve();
    for (let i = 0; i < filled.length - 1; i += 1) {
        const current = filled[i];
        const next = filled[i + 1];
        if (!current.item.location.lng || !next.item.location.lng) {
            current.transport = null;
            continue;
        }
        if (current.transport && current.transport.fromUser) {
            continue; // 用户手选的方案不动
        }
        chain = chain.then(() => amap.measureDistance({
            origins: current.item.location.lng + ',' + current.item.location.lat,
            destination: next.item.location.lng + ',' + next.item.location.lat,
            type: type,
        }).then(result => {
            current.transport = result.error || !result.data
                ? null
                : {
                    mode: type === 3 ? 'transit' : 'driving',
                    minutes: result.data.minutes,
                    label: type === 3 ? '公交' : '驾车',
                    fromUser: false,
                };
        }));
    }
    return chain;
}

// 一键顺路：锁定时段为锚点，其间未锁定时段的内容按最近邻重排（时段本身的时间不变）。
// 返回 Promise<changed: boolean>
function optimizeDay(day, amapType) {
    const filled = filledSlots(day);
    if (filled.length < 3) {
        return Promise.resolve(false);
    }

    const freeSlots = filled.filter(slot => !slot.locked);
    if (freeSlots.length < 2) {
        return Promise.resolve(false);
    }

    const freeItems = freeSlots.map(slot => slot.item);
    // 串线起点：优先用当天出发点，其次用第一个已填项（可能是锁定项）
    const anchorWithLocation = filled.find(slot => slot.item.location.lng);
    const origin = day.start && day.start.location.lng
        ? day.start.location
        : (anchorWithLocation ? anchorWithLocation.item.location : null);
    if (!origin) {
        return Promise.resolve(false);
    }

    const ordered = nearestNeighborChain(freeItems, origin);
    freeSlots.forEach((slot, index) => {
        if (index < ordered.length) {
            slot.item = ordered[index];
        }
    });

    return refreshTransports(day, amapType).then(() => true);
}

// 最近邻串线：从 origin 依次选最近的未用地点。
function nearestNeighborChain(items, origin) {
    const remaining = items.filter(item => item.location.lng);
    const ordered = [];
    let current = origin;

    while (remaining.length > 0) {
        let bestIndex = 0;
        let bestDistance = Infinity;
        remaining.forEach((item, index) => {
            const distance = Math.abs(item.location.lng - current.lng) + Math.abs(item.location.lat - current.lat);
            if (distance < bestDistance) {
                bestDistance = distance;
                bestIndex = index;
            }
        });
        const picked = remaining.splice(bestIndex, 1)[0];
        ordered.push(picked);
        current = picked.location;
    }
    return ordered;
}

// 按内容建议时长适配时段时间（方案 D 的预览层）：只调整未锁定的已填时段，
// 锁定时段原封不动；返回变更列表 [{slot, newStart, newEnd}]，由页面展示 diff 并确认。
function adaptTimesPreview(day) {
    const slots = (day.slots || []).slice().sort((left, right) => left.startMin - right.startMin);
    const changes = [];
    let prevEnd = 0;

    slots.forEach((slot, index) => {
        if (slot.locked) {
            prevEnd = slot.endMin;
            return;
        }
        if (!slot.item) {
            return;
        }

        const span = slot.endMin - slot.startMin;
        const duration = effectiveDuration(slot.item) || span;
        const nextLocked = slots.slice(index + 1).find(item => item.locked);
        const cap = nextLocked ? nextLocked.startMin : 1440;

        const newStart = Math.max(slot.startMin, prevEnd);
        const newEnd = Math.min(newStart + duration, cap);
        prevEnd = newEnd;

        if (newStart !== slot.startMin || newEnd !== slot.endMin) {
            changes.push({ slot: slot, newStart: newStart, newEnd: newEnd });
        }
    });

    return changes;
}

// 是否存在可自动重排的未锁定时段（>=2 个有位置的未锁定已填项）
function canOptimizeDay(day) {
    const free = (day.slots || []).filter(slot => slot.item && !slot.locked && slot.item.location.lng);
    return free.length >= 2;
}

function filledSlots(day) {
    return (day.slots || [])
        .filter(slot => slot.item)
        .sort((left, right) => left.startMin - right.startMin);
}

module.exports = {
    refreshTransports,
    refreshStartToFirst,
    validateDay,
    optimizeDay,
    canOptimizeDay,
    adaptTimesPreview,
    effectiveDuration,
    isDayFrozen,
    restAfterEleven,
    effectiveGap,
    REST_TRANSPORT_THRESHOLD,
};
