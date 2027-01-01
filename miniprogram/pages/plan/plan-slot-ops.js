const dayOps = require('../../utils/day-ops');
const { timeToMinutes } = require('../../utils/day-template');
const { RECOMMEND_CATS } = require('../../utils/planner');

module.exports = {
    tapAnchor(event) {
        if (!this.data.editMode) {
            return;
        }
        if (this._dragJustMoved) {
            this._dragJustMoved = false;
            return;
        }
        const anchorKey = event.currentTarget.dataset.anchor;
        if (!anchorKey) {
            return;
        }
        if (this.data.placingAnchor === anchorKey) {
            this.setData({ placingAnchor: '' });
            return;
        }
        this.setData({ placingAnchor: anchorKey, expandedSlot: '' });
        wx.showToast({ title: '点击要安排的时间段', icon: 'none' });
    },

    tapSlotCard(event) {
        if (this._dragJustMoved) {
            this._dragJustMoved = false;
            return;
        }
        const slotKey = event.currentTarget.dataset.slot;
        if (!slotKey) {
            return;
        }

        // 只读查看态：点卡片 = 跳导航，不能展开编辑操作
        if (!this.data.editMode) {
            this.openNavigation(event);
            return;
        }

        if (this.data.placingAnchor !== '') {
            this.placeAnchorToSlot(slotKey);
            return;
        }
        this.setData({
            expandedSlot: this.data.expandedSlot === slotKey ? '' : slotKey,
        });
    },

    placeAnchorToSlot(slotKey) {
        const rawDay = this.getRawDay();
        if (!rawDay) {
            return;
        }
        const anchorIndex = (rawDay.anchorPool || []).findIndex(anchor => anchor.key === this.data.placingAnchor);
        if (anchorIndex === -1) {
            this.setData({ placingAnchor: '' });
            return;
        }
        const anchor = rawDay.anchorPool[anchorIndex];
        const target = this.findSlotByKey(rawDay, slotKey);
        if (!target || !target.slot) {
            this.setData({ placingAnchor: '' });
            return;
        }

        target.slot.item = {
            poiId: anchor.poiId || '',
            name: anchor.name,
            type: '景点',
            location: {
                lng: anchor.location.lng,
                lat: anchor.location.lat,
                address: anchor.address || '',
            },
            cost: 0,
            note: '你指定必去的地点',
            aiEstimated: false,
            anchored: true,
            transportToNext: { mode: '', minutes: 0 },
        };
        rawDay.anchorPool.splice(anchorIndex, 1);

        this.setData({ placingAnchor: '' });
        this.saveAndRefresh(target.dayIndex);
    },

    // ---------- 时段操作 ----------

    slotTimeChange(event) {
        const slotRef = this.findSlotByKey(this.getRawDay(), event.currentTarget.dataset.slot);
        if (!slotRef || !slotRef.slot) {
            return;
        }
        const value = timeToMinutes(event.detail.value);
        if (value === null) {
            return;
        }
        const field = event.currentTarget.dataset.field === 'end' ? 'endMin' : 'startMin';
        const slot = slotRef.slot;

        if (field === 'startMin') {
            const rawDay = this.getRawDay();
            const prev = rawDay && rawDay.slots[rawDay.slots.indexOf(slot) - 1];
            let start = value;
            if (prev && start < prev.endMin) {
                start = Math.min(prev.endMin, Math.max(0, slot.endMin - 15));
                wx.showToast({ title: '开始时间已避开上一时段', icon: 'none' });
            }
            slot.startMin = start;
            // 只动自己：保持持续时长，结束时间跟着走；与其他时段的冲突由通行卡泛红提示
            const duration = slot.item ? dayOps.effectiveDuration(slot.item) : (slot.endMin - slot.startMin);
            slot.endMin = Math.min(1440, start + duration);
        } else {
            slot.endMin = Math.max(slot.startMin + 15, Math.min(1440, value));
            if (slot.item) {
                // 直接改结束时间 = 直接定义持续时长
                slot.item.userDurationMin = slot.endMin - slot.startMin;
            }
        }

        if (slot.rest && (slot.rest.startMin < slot.startMin || slot.rest.endMin > slot.endMin)) {
            slot.rest = null;
        }
        this.saveAndRefresh(slotRef.dayIndex);
    },

    recommend(event) {
        // 跳转独立推荐页：AI/高德生成候选，用户点选后回填本时段
        const slotKey = event.currentTarget.dataset.slot;
        const catKey = event.currentTarget.dataset.cat;
        if (!slotKey || !RECOMMEND_CATS[catKey]) {
            return;
        }
        wx.navigateTo({
            url: '/pages/recommend/recommend?tripId=' + this.data.tripId + '&day=' + this.data.activeDay + '&slot=' + slotKey + '&cat=' + catKey,
        });
    },

    incrDuration(event) {
        this.stepDuration(event.currentTarget.dataset.slot, 15);
    },

    decrDuration(event) {
        this.stepDuration(event.currentTarget.dataset.slot, -15);
    },

    // 持续时长改动：只影响自己这张卡（结束时间 = 开始 + 新时长）；
    // 与其他时段的冲突不靠顺延解决，而是由通行卡泛红 + 「检查」提示
    stepDuration(slotKey, delta) {
        const slotRef = this.findSlotByKey(this.getRawDay(), slotKey);
        if (!slotRef || !slotRef.slot) {
            return;
        }
        const slot = slotRef.slot;
        const item = slot.item;

        const current = dayOps.effectiveDuration(item) || (slot.endMin - slot.startMin);
        const next = Math.max(15, Math.min(720, current + delta));
        if (next === current) {
            return;
        }

        slot.endMin = Math.max(slot.startMin + 15, Math.min(1440, slot.startMin + next));
        if (item) {
            item.userDurationMin = slot.endMin - slot.startMin;
        }

        if (slot.rest && (slot.rest.startMin < slot.startMin || slot.rest.endMin > slot.endMin)) {
            slot.rest = null;
        }
        this.saveAndRefresh(slotRef.dayIndex);
    },

    addRest(event) {
        const slotRef = this.findSlotByKey(this.getRawDay(), event.currentTarget.dataset.slot);
        if (!slotRef || !slotRef.slot) {
            return;
        }
        if (slotRef.slot.rest) {
            wx.showToast({ title: '该时段已有休息', icon: 'none' });
            return;
        }
        const span = slotRef.slot.endMin - slotRef.slot.startMin;
        if (span < 15) {
            wx.showToast({ title: '时段不足 15 分钟，无法设休息', icon: 'none' });
            return;
        }
        slotRef.slot.rest = {
            startMin: slotRef.slot.endMin - Math.min(30, span),
            endMin: slotRef.slot.endMin,
        };
        this.saveAndRefresh(slotRef.dayIndex);
    },

    restTimeChange(event) {
        const slotRef = this.findSlotByKey(this.getRawDay(), event.currentTarget.dataset.slot);
        if (!slotRef || !slotRef.slot || !slotRef.slot.rest) {
            return;
        }
        const value = timeToMinutes(event.detail.value);
        if (value === null) {
            return;
        }
        const slot = slotRef.slot;
        // 休息可在所属时段内任意选（如 09:00-12:00 内任意区间），但不能越出该时段
        const clamped = Math.max(slot.startMin, Math.min(slot.endMin, value));
        const field = event.currentTarget.dataset.field === 'end' ? 'endMin' : 'startMin';
        slot.rest[field] = clamped;
        if (slot.rest.endMin - slot.rest.startMin < 15) {
            if (field === 'startMin') {
                slot.rest.endMin = Math.min(slot.endMin, slot.rest.startMin + 15);
                if (slot.rest.endMin - slot.rest.startMin < 15) {
                    slot.rest.startMin = Math.max(slot.startMin, slot.rest.endMin - 15);
                }
            } else {
                slot.rest.startMin = Math.max(slot.startMin, slot.rest.endMin - 15);
            }
        }
        this.saveAndRefresh(slotRef.dayIndex);
    },

    removeRest(event) {
        const slotRef = this.findSlotByKey(this.getRawDay(), event.currentTarget.dataset.slot);
        if (!slotRef || !slotRef.slot) {
            return;
        }
        slotRef.slot.rest = null;
        this.saveAndRefresh(slotRef.dayIndex);
    },

    // ---------- 页面内确认弹层（不依赖 wx.showModal）----------

};
