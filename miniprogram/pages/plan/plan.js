const { createTripStore } = require('../../utils/trip-store');
const { generateDraft, generateBlankDraft, RECOMMEND_CATS } = require('../../utils/planner');
const dayOps = require('../../utils/day-ops');
const amapRoutes = require('../../utils/amap');
const { minutesToText, timeToMinutes, formatDuration } = require('../../utils/day-template');
const { normalizeCategory } = require('../../utils/categories');

const store = createTripStore();
const planView = require('./plan-view');
const planSlotOps = require('./plan-slot-ops');
const planSheets = require('./plan-sheets');
const planCheck = require('./plan-check');
const planDrag = require('./plan-drag');

Page(Object.assign({}, planView, planSlotOps, planSheets, planCheck, planDrag, {
    data: {
        viewState: 'loading', // loading / error / ready
        errorMessage: '',
        tripId: '',
        title: '',
        city: '',
        demoNotice: false,
        days: [],
        activeDay: 0,
        markers: [],
        mapCenter: { longitude: 116.397, latitude: 39.909 },
        placingAnchor: '', // 正在放置的锚点池 key
        expandedSlot: '',  // 展开操作区的时段 key
        frozenDay: false,  // 当前天距执行不足 3 小时
        dragging: false,   // 拖拽进行中
        dragGhost: { x: 0, y: 0, name: '', width: 280 },
        dragOverKey: '',   // 拖拽悬停的目标时段 key
        checkResult: null, // { ok, items, showOptions, canOptimize }
        adaptPreview: null, // { rows: [{key, oldText, newText}] }
        optimizing: false,
        showSlotDraft: false, // 新时段草稿弹层
        draftSlot: { startText: '12:00', minutes: 60, endText: '13:00' },
        showTransport: false, // 通行方案弹层
        transportSheet: { fromName: '', toName: '', options: [], busy: false, current: 0 },
        checked: false, // 是否已通过「检查」才能确定行程
        confirmState: null, // { title, content, confirmText, cancelText, danger } 页面内确认弹层
        editMode: false, // false=只读查看（首页点 day 进入）；true=编辑态（创建后 / 点修改进入）
    },

    onLoad(options) {
        const tripId = options && options.id ? String(options.id) : '';
        const initialDay = options && options.day ? Number(options.day) : 0;
        // edit=1 进入编辑态（创建流程生成后 / 首页点「修改」）；否则为只读查看态
        const editMode = Boolean(options && options.edit === '1');
        this.setData({ tripId: tripId, activeDay: initialDay, editMode: editMode });
        this.loadTrip();
    },

    onShow() {
        // 从推荐页等返回时，静默刷新本地数据
        if (this.data.tripId && this.trip && this.data.viewState === 'ready') {
            store.get(this.data.tripId).then(result => {
                if (result.error) {
                    return;
                }
                this.trip = result.data;
                this.renderItinerary(this.trip.itinerary || [], this.data.demoNotice);
            });
        }
    },

    handleRetry() {
        this.loadTrip();
    },

    handleRegenerate() {
        this.generate();
    },

    loadTrip() {
        if (this.data.tripId === '') {
            this.setData({ viewState: 'error', errorMessage: '行程 id 缺失' });
            return;
        }

        this.setData({ viewState: 'loading', errorMessage: '' });

        store.get(this.data.tripId).then(result => {
            if (result.error) {
                this.setData({ viewState: 'error', errorMessage: result.error.message || '行程加载失败' });
                return;
            }
            this.trip = result.data;
            const itinerary = result.data.itinerary || [];
            if (result.data.status === 'ready' && itinerary.length > 0) {
                this.renderItinerary(itinerary, false);
            } else {
                this.generate();
            }
        });
    },

    generate() {
        const trip = this.trip;
        if (!trip) {
            this.setData({ viewState: 'error', errorMessage: '行程不存在' });
            return;
        }

        this.setData({
            viewState: 'loading',
            errorMessage: '',
            placingAnchor: '',
            expandedSlot: '',
            checkResult: null,
            checked: false,
        });
        const generator = trip.freeDesign ? generateBlankDraft : generateDraft;
        store.update(trip.id, { status: 'drafting' }).then(() => {
            generator(trip).then(result => {
                if (result.error) {
                    store.update(trip.id, { status: 'error' });
                    this.setData({
                        viewState: 'error',
                        errorMessage: result.error.message || '生成失败，请重试',
                    });
                    return;
                }
                store.update(trip.id, { status: 'ready', itinerary: result.data }).then(() => {
                    this.trip = { ...this.trip, status: 'ready', itinerary: result.data };
                    this.renderItinerary(result.data, Boolean(result.demo));
                });
            });
        });
    },

    renderItinerary(itinerary, isDemo) {
        const daysView = (itinerary || []).map((day, dayIndex) => this.buildDayView(day, dayIndex));
        const hasContent = daysView.length > 0 && daysView.some(day => day.slots.length > 0);

        this.setData({
            viewState: hasContent ? 'ready' : 'error',
            errorMessage: hasContent ? '' : '行程为空，请重新生成',
            title: this.trip.title,
            city: this.trip.city,
            demoNotice: isDemo,
            days: daysView,
            activeDay: Math.min(this.data.activeDay, Math.max(0, daysView.length - 1)),
            frozenDay: dayOps.isDayFrozen(this.trip.itinerary[Math.min(this.data.activeDay, Math.max(0, daysView.length - 1))], this.trip),
        });
        this.updateMarkers();
    },


    switchDay(event) {
        const dayIndex = Number(event.currentTarget.dataset.index) || 0;
        this.setData({
            activeDay: dayIndex,
            expandedSlot: '',
            placingAnchor: '',
            checkResult: null,
            frozenDay: dayOps.isDayFrozen(this.trip && this.trip.itinerary ? this.trip.itinerary[dayIndex] : null, this.trip),
        });
        this.updateMarkers();
    },

    // 修改该天入口已移至首页 day 子文件夹（handleEditDay）

    updateMarkers() {
        const dayIndex = this.data.activeDay;
        const rawDay = this.trip && Array.isArray(this.trip.itinerary) ? this.trip.itinerary[dayIndex] : null;
        const markers = [];
        let center = null;

        if (rawDay && Array.isArray(rawDay.slots)) {
            rawDay.slots.forEach(slot => {
                if (slot.item && slot.item.location && slot.item.location.lng) {
                    markers.push({
                        id: markers.length,
                        latitude: slot.item.location.lat,
                        longitude: slot.item.location.lng,
                        title: slot.item.name,
                        width: 24,
                        height: 24,
                        callout: { content: slot.item.name, display: 'BYCLICK', padding: 6, borderRadius: 6 },
                    });
                    if (!center) {
                        center = { longitude: slot.item.location.lng, latitude: slot.item.location.lat };
                    }
                }
            });
        }

        this.setData({
            markers: markers,
            mapCenter: center || { longitude: 116.397, latitude: 39.909 },
        });
    },

    // ---------- 锚点池 ----------

    askConfirm(opts) {
        const options = opts || {};
        this._confirmCallback = options.onConfirm || null;
        this.setData({
            confirmState: {
                title: options.title || '',
                content: options.content || '',
                confirmText: options.confirmText || '确定',
                cancelText: options.cancelText || '取消',
                danger: Boolean(options.danger),
            },
        });
    },

    cancelConfirm() {
        this._confirmCallback = null;
        this.setData({ confirmState: null });
    },

    confirmOk() {
        const callback = this._confirmCallback;
        this._confirmCallback = null;
        this.setData({ confirmState: null });
        if (typeof callback === 'function') {
            callback();
        }
    },

    clearSlot(event) {
        const slotRef = this.findSlotByKey(this.getRawDay(), event.currentTarget.dataset.slot);
        if (!slotRef || !slotRef.slot || !slotRef.slot.item) {
            return;
        }
        this.askConfirm({
            title: '清空该时段',
            content: '将移除「' + slotRef.slot.item.name + '」，时段保留。',
            onConfirm: () => {
                slotRef.slot.item = null;
                this.saveAndRefresh(slotRef.dayIndex);
            },
        });
    },

    toggleLock(event) {
        const slotRef = this.findSlotByKey(this.getRawDay(), event.currentTarget.dataset.slot);
        if (!slotRef || !slotRef.slot) {
            return;
        }
        slotRef.slot.locked = !slotRef.slot.locked;
        wx.showToast({
            title: slotRef.slot.locked ? '已锁定，优化不动它' : '已解除锁定',
            icon: 'none',
        });
        this.saveAndRefresh(slotRef.dayIndex);
    },

    deleteSlot(event) {
        const slotRef = this.findSlotByKey(this.getRawDay(), event.currentTarget.dataset.slot);
        if (!slotRef || !slotRef.slot) {
            return;
        }
        this.askConfirm({
            title: '删除时段',
            content: '删除后该时段从当天消失，是否继续？',
            danger: true,
            onConfirm: () => {
                const slots = this.trip.itinerary[slotRef.dayIndex].slots;
                const index = slots.indexOf(slotRef.slot);
                if (index !== -1) {
                    slots.splice(index, 1);
                }
                this.setData({ expandedSlot: '' });
                this.saveAndRefresh(slotRef.dayIndex);
            },
        });
    },

    // 未点「确定行程」就离开详情：把创建流程中的草稿删掉（首页本就不显示，避免残留脏数据）
    onUnload() {
        if (this.trip && this.trip.draft) {
            const draftId = this.trip.id;
            this.trip.draft = false;
            store.remove(draftId);
        }
    },

    onPageScroll(res) {
        this._pageScrollTop = res.scrollTop;
    },

    noop() {
        // 操作区内部点击阻断冒泡，避免触发卡片展开/锚点放置
    },

    // 高德测量口径：跟随创建页选的市内交通方式（1=驾车，3=公交）
    amapType() {
        return this.trip && this.trip.preference && this.trip.preference.transport === 'driving' ? 1 : 3;
    },

    // keepChecked=true：由「AI 自动优化」触发的刷新不算内容改动，不重置检查状态
    saveAndRefresh(dayIndex, keepChecked) {
        if (!this.trip || !this.data.editMode) {
            return;
        }
        const day = this.trip.itinerary[dayIndex];
        // 执行前 3 小时的天锁定修改（仅已确认的行程）：丢弃内存中的改动并从存储回读
        if (!keepChecked && dayOps.isDayFrozen(day, this.trip)) {
            wx.showToast({ title: '执行前 3 小时，该天已锁定修改', icon: 'none' });
            store.get(this.trip.id).then(result => {
                if (!result.error) {
                    this.trip = result.data;
                    this.renderItinerary(this.trip.itinerary || [], this.data.demoNotice);
                }
            });
            return;
        }
        const itinerary = this.trip.itinerary;
        const tasks = [dayOps.refreshTransports(day, this.amapType())];
        // 出发点到第一站的耗时也随内容变化
        if (day.start && day.start.location.lng) {
            tasks.push(dayOps.refreshStartToFirst(day, this.amapType()));
        }

        Promise.all(tasks).then(() => {
            store.update(this.trip.id, { itinerary: itinerary }).then(() => {
                this.renderItinerary(itinerary, this.data.demoNotice);
                if (!keepChecked) {
                    // 内容变了，之前检查的结果作废，需重新检查才能确定行程
                    this._checkOk = false;
                    this.setData({ checked: false });
                }
            });
        });
    },

    getRawDay() {
        if (!this.trip || !Array.isArray(this.trip.itinerary)) {
            return null;
        }
        return this.trip.itinerary[this.data.activeDay] || null;
    },

    findSlotByKey(rawDay, key) {
        if (!this.trip || !rawDay) {
            return null;
        }
        const dayIndex = this.trip.itinerary.indexOf(rawDay);
        const slot = (rawDay.slots || []).find(item => dayIndex + '-' + item.slotKey === key);
        if (!slot) {
            return null;
        }
        return { dayIndex: dayIndex, slot: slot };
    },

    openNavigation(event) {
        const slotRef = this.findSlotByKey(this.getRawDay(), event.currentTarget.dataset.slot);
        if (!slotRef || !slotRef.slot || !slotRef.slot.item) {
            return;
        }
        const item = slotRef.slot.item;
        if (!item.location || !item.location.lng) {
            wx.showToast({ title: '该行程项暂无位置信息', icon: 'none' });
            return;
        }
        wx.openLocation({
            longitude: item.location.lng,
            latitude: item.location.lat,
            name: item.name,
            address: item.location.address || '',
            scale: 16,
        });
    },
}));
