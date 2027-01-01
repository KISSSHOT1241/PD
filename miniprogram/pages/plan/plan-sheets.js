const amapRoutes = require('../../utils/amap');
const { minutesToText, timeToMinutes } = require('../../utils/day-template');

module.exports = {
    // 新时段草稿：先弹出编辑，用户定好时间和持续时长，点「加入行程」才入库并按时间顺序插入
    addSlot() {
        const rawDay = this.getRawDay();
        const slots = rawDay ? rawDay.slots : [];
        const last = slots[slots.length - 1];
        const startMin = last ? Math.min(last.endMin, 1320) : 540;
        this._draftStartMin = startMin;
        this._draftMinutes = 60;
        this.setData({
            showSlotDraft: true,
            draftSlot: {
                startText: minutesToText(startMin),
                minutes: 60,
                endText: minutesToText(Math.min(1440, startMin + 60)),
            },
        });
    },

    closeSlotDraft() {
        this.setData({ showSlotDraft: false });
    },

    draftStartChange(event) {
        const value = timeToMinutes(event.detail.value);
        if (value === null) {
            return;
        }
        this._draftStartMin = value;
        this.setData({
            draftSlot: {
                ...this.data.draftSlot,
                startText: minutesToText(value),
                endText: minutesToText(Math.min(1440, value + this._draftMinutes)),
            },
        });
    },

    draftIncr() {
        this.stepDraft(15);
    },

    draftDecr() {
        this.stepDraft(-15);
    },

    stepDraft(delta) {
        const next = Math.max(15, Math.min(720, this._draftMinutes + delta));
        if (next === this._draftMinutes) {
            return;
        }
        this._draftMinutes = next;
        this.setData({
            draftSlot: {
                ...this.data.draftSlot,
                minutes: next,
                endText: minutesToText(Math.min(1440, this._draftStartMin + next)),
            },
        });
    },

    draftInsert() {
        const rawDay = this.getRawDay();
        if (!rawDay) {
            return;
        }
        const startMin = this._draftStartMin;
        const endMin = Math.min(1440, startMin + this._draftMinutes);
        const slot = {
            slotKey: 'custom-' + Date.now(),
            startMin: startMin,
            endMin: endMin,
            locked: false,
            rest: null,
            item: null,
        };

        // 按开始时间顺序插入
        const slots = rawDay.slots;
        let insertAt = slots.length;
        for (let i = 0; i < slots.length; i += 1) {
            if (slots[i].startMin > startMin) {
                insertAt = i;
                break;
            }
        }
        slots.splice(insertAt, 0, slot);

        this.setData({ showSlotDraft: false });
        wx.showToast({ title: '已加入行程', icon: 'none' });
        this.saveAndRefresh(this.data.activeDay);
    },

    // ---------- 通行方案（点通行卡修改） ----------

    tapTransport(event) {
        if (!this.data.editMode) {
            return;
        }
        const key = String(event.currentTarget.dataset.key || '');
        const parts = key.split('-transport-');
        if (parts.length !== 2) {
            return;
        }
        const dayIndex = Number(parts[0]);
        const pairIndex = Number(parts[1]);
        const day = this.trip && this.trip.itinerary ? this.trip.itinerary[dayIndex] : null;
        if (!day || !day.slots) {
            return;
        }
        const from = day.slots[pairIndex];
        const to = day.slots[pairIndex + 1];
        if (!from || !to) {
            return;
        }
        if (!from.item || !to.item || !from.item.location.lng || !to.item.location.lng) {
            wx.showToast({ title: '前后时段都需要具体地点才能查路线', icon: 'none' });
            return;
        }

        this._transportCtx = { dayIndex: dayIndex, from: from, to: to };
        this.setData({
            showTransport: true,
            transportSheet: {
                fromName: from.item.name,
                toName: to.item.name,
                options: [],
                busy: true,
                current: from.transport && from.transport.minutes > 0 ? from.transport.minutes : 0,
            },
        });
        this.fetchTransportOptions(from, to);
    },

    fetchTransportOptions(from, to) {
        const origin = from.item.location.lng + ',' + from.item.location.lat;
        const destination = to.item.location.lng + ',' + to.item.location.lat;
        const driving = this.trip.preference && this.trip.preference.transport === 'driving';

        const request = driving
            ? amapRoutes.drivingRoutes({ origin: origin, destination: destination })
            : amapRoutes.geocodeCity({ address: this.trip.city }).then(result => {
                if (result.error || !result.data.adcode) {
                    return { data: [], error: result.error || { code: 'GEO', message: '无法定位城市' } };
                }
                return amapRoutes.transitRoutes({ origin: origin, destination: destination, adcode: result.data.adcode });
            });

        request.then(result => {
            const options = result.error ? [] : (result.data || []);
            this.setData({
                transportSheet: {
                    ...this.data.transportSheet,
                    busy: false,
                    options: options,
                },
            });
            if (result.error) {
                wx.showToast({ title: result.error.message || '路线查询失败', icon: 'none' });
            }
        });
    },

    pickTransportOption(event) {
        const index = Number(event.currentTarget.dataset.index) || 0;
        const ctx = this._transportCtx;
        const option = this.data.transportSheet.options[index];
        if (!ctx || !option) {
            return;
        }
        ctx.from.transport = {
            mode: this.trip.preference && this.trip.preference.transport === 'driving' ? 'driving' : 'transit',
            minutes: option.minutes,
            label: option.label,
            fromUser: true,
        };
        this._transportCtx = null;
        this.setData({ showTransport: false });
        wx.showToast({ title: '通行时间已更新为约 ' + option.minutes + ' 分钟', icon: 'none' });
        this.saveAndRefresh(ctx.dayIndex);
    },

    closeTransport() {
        this._transportCtx = null;
        this.setData({ showTransport: false });
    },

    // ---------- 合理性检查与顺路优化 ----------

};
