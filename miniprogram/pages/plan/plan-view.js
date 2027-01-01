const dayOps = require('../../utils/day-ops');
const { minutesToText, timeToMinutes, formatDuration } = require('../../utils/day-template');
const { normalizeCategory } = require('../../utils/categories');

module.exports = {
    buildDayView(day, dayIndex) {
        const slotsView = (day.slots || []).map(slot => {
            const item = slot.item;
            const span = slot.endMin - slot.startMin;
            const eff = dayOps.effectiveDuration(item) || span;
            const over = Boolean(item) && eff > span;
            const effText = eff > 0 ? formatDuration(eff) : '';
            return {
                rowType: 'slot',
                key: dayIndex + '-' + slot.slotKey,
                slotKey: slot.slotKey,
                timeText: minutesToText(slot.startMin) + ' - ' + minutesToText(slot.endMin),
                startText: minutesToText(slot.startMin),
                endText: minutesToText(slot.endMin),
                locked: slot.locked,
                over: over,
                overText: '持续 ' + effText + ' / 时段 ' + formatDuration(span),
                effDurationText: effText,
                effMinutes: eff,
                canStep: true,
                tintRed: false,
                item: item ? {
                    name: item.name,
                    typeName: normalizeCategory(item.type),
                    aiDurationText: item.durationMin > 0 && item.userDurationMin <= 0
                        ? 'AI 建议 ' + formatDuration(item.durationMin)
                        : item.userDurationMin > 0 && item.durationMin > 0
                            ? 'AI 建议 ' + formatDuration(item.durationMin) + '（已按你的设置执行）'
                            : '',
                    costText: item.cost > 0 ? '¥' + item.cost : '',
                    note: item.note || '',
                    aiEstimated: item.aiEstimated,
                    anchored: item.anchored,
                    address: item.location.address || '',
                } : null,
                rest: slot.rest ? {
                    timeText: minutesToText(slot.rest.startMin) + ' - ' + minutesToText(slot.rest.endMin),
                    startText: minutesToText(slot.rest.startMin),
                    endText: minutesToText(slot.rest.endMin),
                    counts: dayOps.restAfterEleven(slot) > 0,
                } : null,
            };
        });

        // 通行卡 + 紧张判定：下一时段开始 - 上一时段结束 < 通行时间 → 前后两张时段卡和通行卡一起泛红
        const rows = [];

        // 每天第一张时段卡上方：出发点 → 第一站的通行卡（间隔无穷，通行时间照常计算）
        if (day.start && day.start.name) {
            const toFirst = day.start.toFirstMinutes > 0 ? day.start.toFirstMinutes : 0;
            rows.push({
                rowType: 'transport',
                key: dayIndex + '-transport-start',
                gapText: '间隔 无穷 · ' + (toFirst > 0
                    ? '通行约 ' + toFirst + ' 分钟（自' + day.start.name + '出发）'
                    : '通行时间待测（自' + day.start.name + '出发）'),
                tight: false,
                clickable: false,
            });
        }

        for (let i = 0; i < slotsView.length; i += 1) {
            rows.push(slotsView[i]);
            if (i === slotsView.length - 1) {
                continue;
            }
            const from = day.slots[i];
            const to = day.slots[i + 1];
            const gap = dayOps.effectiveGap(from, to);
            const restDeduct = dayOps.restAfterEleven(from);
            // 通行方案存放在时段上：用户手选（fromUser）优先，否则为测量默认值
            const transport = from.transport && from.transport.minutes > 0 ? from.transport.minutes : 0;
            const transportLabel = from.transport && from.transport.label ? from.transport.label : '';
            // 通行时间只对「前后都已填内容」的相邻时段展示（测量口径即如此）
            const hasTransport = Boolean(from.item) && Boolean(to.item) && transport > 0;
            const tight = gap < 0 || (hasTransport && gap < transport);

            const gapText = gap < 0
                ? '时间重叠 ' + (-gap) + ' 分钟'
                : '间隔 ' + formatDuration(gap) +
                    (restDeduct > 0 ? '（已扣 11:00 后休息 ' + restDeduct + ' 分钟）' : '') +
                    (hasTransport ? ' · 通行约 ' + transport + ' 分钟（' + transportLabel + '）' : ' · 通行时间待测');

            if (tight) {
                slotsView[i].tintRed = true;
                slotsView[i + 1].tintRed = true;
            }

            rows.push({
                rowType: 'transport',
                key: dayIndex + '-transport-' + i,
                gapText: gapText,
                tight: tight,
                clickable: true,
            });
        }

        return {
            label: 'Day ' + (dayIndex + 1),
            dateText: day.date || '日期待定',
            index: dayIndex,
            startName: day.start && day.start.name ? day.start.name : '',
            startTimeText: day.start && day.start.time ? day.start.time : '',
            startToFirstText: day.start && day.start.toFirstMinutes > 0
                ? '到第一站约 ' + day.start.toFirstMinutes + ' 分钟'
                : '',
            startArrivalText: day.start && day.start.time && day.start.toFirstMinutes > 0
                ? '预计 ' + minutesToText(Math.min(1440, (timeToMinutes(day.start.time) || 0) + day.start.toFirstMinutes)) + ' 到达第一站'
                : '',
            anchorPool: (day.anchorPool || []).map(anchor => ({
                key: anchor.key,
                name: anchor.name,
                address: anchor.address || '',
            })),
            slots: slotsView,
            rows: rows,
        };
    },

    // ---------- 展示 ----------

};
