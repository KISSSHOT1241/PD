const dayOps = require('../../utils/day-ops');
const { minutesToText } = require('../../utils/day-template');
const { createTripStore } = require('../../utils/trip-store');
const store = createTripStore();

module.exports = {
    runCheck() {
        const rawDay = this.getRawDay();
        if (!rawDay || this.data.optimizing) {
            return;
        }
        this.setData({
            checkResult: { ok: true, items: [{ level: 'info', text: '正在检查，请稍候…' }], showOptions: false },
        });

        dayOps.validateDay(rawDay, this.amapType(), this.trip.preference ? this.trip.preference.pace : 'easy').then(warnings => {
            this._checkOk = warnings.length === 0;
            const items = [];
            if (warnings.length === 0) {
                items.push({ level: 'info', text: '各行程项之间的通行时间足够，安排合理。' });
                if (dayOps.canOptimizeDay(rawDay)) {
                    items.push({ level: 'info', text: '当前顺序基本顺路，仍可尝试优化进一步压缩路程。' });
                }
            } else {
                warnings.forEach(warning => items.push(warning));
            }

            this.setData({
                checkResult: {
                    ok: warnings.length === 0,
                    items: items,
                    showOptions: true,
                    canOptimize: dayOps.canOptimizeDay(rawDay),
                },
                checked: true,
            });
        });
    },

    checkOptimize() {
        const rawDay = this.getRawDay();
        if (!rawDay || this.data.optimizing) {
            return;
        }
        this.setData({ optimizing: true });
        dayOps.optimizeDay(rawDay, this.amapType()).then(changed => {
            this.setData({ optimizing: false });
            return dayOps.validateDay(rawDay, this.amapType(), this.trip.preference ? this.trip.preference.pace : 'easy').then(warnings => {
                const items = [];
                if (!changed) {
                    items.push({ level: 'info', text: '没有可调整的未锁定时段，顺序未变。' });
                } else if (warnings.length === 0) {
                    items.push({ level: 'info', text: '已按顺路重排（锁定项未动），复查通过。' });
                } else {
                    items.push({ level: 'info', text: '已自动重排（锁定项未动），仍有以下问题：' });
                    warnings.forEach(warning => items.push(warning));
                }
                this.setData({
                    checkResult: { ok: warnings.length === 0, items: items, showOptions: false },
                    checked: true,
                });
                this._checkOk = warnings.length === 0;
                if (changed) {
                    this.saveAndRefresh(this.data.activeDay, true);
                }
            });
        });
    },

    // 确定行程：必须先检查；检查未通过时弹确认框。数据全程实时保存，此处仅确认收尾
    confirmTrip() {
        if (!this.data.checked) {
            wx.showToast({ title: '请先点「检查」', icon: 'none' });
            return;
        }
        if (!this._checkOk) {
            this.askConfirm({
                title: '检查未通过',
                content: '当前安排仍存在时间问题，是否依旧保留？',
                confirmText: '依旧保留',
                cancelText: '再改改',
                danger: true,
                onConfirm: () => this.finishTrip(),
            });
            return;
        }
        this.finishTrip();
    },

    finishTrip() {
        // 确定后行程进入「已确认」状态：3 小时冻结规则从此生效；草稿标记清掉，正式出现在首页
        this.trip.confirmed = true;
        this.trip.draft = false;
        store.update(this.trip.id, { confirmed: true, draft: false }).then(() => {
            wx.showToast({ title: '行程已确定', icon: 'success' });
            // 创建流程（index → create → plan）确认后回首页；从首页「修改」进来（index → plan）回 1 层
            const pages = getCurrentPages();
            const prev = pages.length >= 2 ? pages[pages.length - 2] : null;
            const delta = prev && prev.route === 'pages/create/create' ? 2 : 1;
            setTimeout(() => {
                wx.navigateBack({ delta: delta });
            }, 600);
        });
    },

    // ---------- 按内容适配时间（方案 D） ----------

    runAdapt() {
        const rawDay = this.getRawDay();
        if (!rawDay) {
            return;
        }
        const changes = dayOps.adaptTimesPreview(rawDay);
        if (changes.length === 0) {
            wx.showToast({ title: '各时段与内容时长已匹配', icon: 'none' });
            return;
        }
        this._adaptChanges = changes;
        const rows = changes.map(change => ({
            key: this.data.activeDay + '-' + change.slot.slotKey,
            oldText: minutesToText(change.slot.startMin) + ' - ' + minutesToText(change.slot.endMin),
            newText: minutesToText(change.newStart) + ' - ' + minutesToText(change.newEnd),
        }));
        this.setData({ adaptPreview: { rows: rows } });
    },

    confirmAdapt() {
        const changes = this._adaptChanges || [];
        changes.forEach(change => {
            change.slot.startMin = change.newStart;
            change.slot.endMin = change.newEnd;
        });
        this._adaptChanges = null;
        this.setData({ adaptPreview: null });
        this.saveAndRefresh(this.data.activeDay);
        wx.showToast({ title: '已按内容适配时段时间', icon: 'none' });
    },

    cancelAdapt() {
        this._adaptChanges = null;
        this.setData({ adaptPreview: null });
    },

    // ---------- 拖拽（时段换内容 / 锚点放置） ----------

};
