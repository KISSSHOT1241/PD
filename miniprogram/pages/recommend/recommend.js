const { createTripStore } = require('../../utils/trip-store');
const { generateChangeRecommendations, RECOMMEND_CATS, normalizeCategory } = require('../../utils/planner');
const dayOps = require('../../utils/day-ops');
const amap = require('../../utils/amap');

const store = createTripStore();

const GROUPS = [
    { key: 'along', label: '顺路' },
    { key: 'nearby', label: '附近地点' },
];

Page({
    data: {
        viewState: 'loading', // loading / error / ready
        errorMessage: '',
        catLabel: '',
        slotName: '',
        contextText: '',
        demo: false,
        groups: GROUPS,
        activeGroup: '', // ''=全部 / 'along'=顺路 / 'nearby'=附近地点
        options: [],     // 全部候选
        visibleOptions: [], // 按当前筛选展示
        pickedKey: '',
        confirming: false,
    },

    onLoad(options) {
        const tripId = options.tripId || '';
        const dayIndex = Number(options.day) || 0;
        const slotKey = options.slot || '';
        const catKey = options.cat || '';
        const cat = RECOMMEND_CATS[catKey];

        if (!tripId || !cat) {
            this.setData({ viewState: 'error', errorMessage: '参数缺失，请返回重试' });
            return;
        }

        this._catKey = catKey;
        this.setData({ catLabel: cat.label, viewState: 'loading' });

        store.get(tripId).then(result => {
            if (result.error) {
                this.setData({ viewState: 'error', errorMessage: result.error.message || '行程加载失败' });
                return;
            }
            this.trip = result.data;
            const day = (this.trip.itinerary || [])[dayIndex];
            const slot = day ? (day.slots || []).find(item => dayIndex + '-' + item.slotKey === slotKey) : null;
            if (!day || !slot) {
                this.setData({ viewState: 'error', errorMessage: '找不到目标时段，请返回重试' });
                return;
            }

            this._ctx = { tripId: tripId, dayIndex: dayIndex, day: day, slot: slot };
            const prev = this.findNeighbor(day, slot, 'before');
            const next = this.findNeighbor(day, slot, 'after');
            const current = slot.item ? { name: slot.item.name, address: (slot.item.location && slot.item.location.address) || '' } : null;
            const contextParts = [];
            if (prev) {
                contextParts.push('前：' + prev.name);
            }
            if (current) {
                contextParts.push('当前：' + current.name);
            }
            if (next) {
                contextParts.push('后：' + next.name);
            }
            this.setData({
                slotName: current ? current.name : '空时段',
                contextText: contextParts.join(' → ') || '结合当天前后行程计算顺路地点',
            });

            // 第一阶段：只交给 AI 计算顺路/附近候选与说明，不请求高德
            generateChangeRecommendations({
                city: this.trip.city,
                catKey: catKey,
                catLabel: cat.label,
                prev: prev,
                current: current,
                next: next,
                transport: this.trip.preference && this.trip.preference.transport,
            }).then(res => {
                if (res.error || !res.data || res.data.length === 0) {
                    this.setData({
                        viewState: 'error',
                        errorMessage: res.error ? res.error.message : '没有拿到合适的推荐，请返回重试',
                    });
                    return;
                }
                const options = res.data.map((item, index) => ({
                    key: item.key || 'change-' + index,
                    name: item.name,
                    group: item.group === 'nearby' ? 'nearby' : 'along',
                    groupLabel: item.group === 'nearby' ? '附近地点' : '顺路',
                    category: item.category || cat.label,
                    reason: item.reason || '',
                    distanceText: item.distanceText || '',
                }));
                this.setData({
                    viewState: 'ready',
                    demo: Boolean(res.demo),
                    options: options,
                    visibleOptions: options,
                });
            });
        });
    },

    // 找目标时段之前/之后最近的一个已填地点；之前没有时退回当天出发点
    findNeighbor(day, slot, direction) {
        const filled = (day.slots || [])
            .filter(item => item.item && item.item.name)
            .sort((a, b) => a.startMin - b.startMin);
        if (direction === 'before') {
            const before = filled.filter(item => item.startMin < slot.startMin && item !== slot);
            if (before.length > 0) {
                const item = before[before.length - 1].item;
                return { name: item.name, address: (item.location && item.location.address) || '', location: item.location };
            }
            if (day.start && day.start.name) {
                return { name: day.start.name, address: day.start.address || '', location: day.start.location };
            }
            return null;
        }
        const after = filled.filter(item => item.startMin > slot.startMin && item !== slot);
        if (after.length > 0) {
            const item = after[0].item;
            return { name: item.name, address: (item.location && item.location.address) || '', location: item.location };
        }
        return null;
    },

    pickGroup(event) {
        const group = event.currentTarget.dataset.group || '';
        const next = this.data.activeGroup === group ? '' : group;
        const visibleOptions = next
            ? this.data.options.filter(item => item.group === next)
            : this.data.options;
        this.setData({ activeGroup: next, visibleOptions: visibleOptions });
    },

    // 第二阶段：用户确定某个候选后，才向高德取回确定的 POI 信息
    pickOption(event) {
        if (this.data.confirming) {
            return;
        }
        const index = Number(event.currentTarget.dataset.index) || 0;
        const option = this.data.visibleOptions[index];
        const ctx = this._ctx;
        if (!option || !ctx) {
            return;
        }
        this.setData({ pickedKey: option.key, confirming: true });
        wx.showLoading({ title: '正在向高德确认地点…', mask: true });

        amap.searchPlace({
            keywords: option.name,
            city: this.trip.city,
            citylimit: true,
            offset: 5,
            page: 1,
        }).then(result => {
            wx.hideLoading();
            this.setData({ confirming: false, pickedKey: '' });
            const poi = result && !result.error && result.data && result.data[0];
            if (!poi || !poi.location || !poi.location.lng) {
                wx.showToast({ title: '高德未找到该地点，换一个试试', icon: 'none' });
                return;
            }
            this.applyOption(ctx, option, poi);
        });
    },

    applyOption(ctx, option, poi) {
        ctx.slot.item = {
            poiId: poi.poiId || '',
            name: poi.name,
            type: normalizeCategory(this.data.catLabel),
            location: {
                lng: poi.location.lng,
                lat: poi.location.lat,
                address: poi.address || '',
            },
            durationMin: 0,
            userDurationMin: 0,
            cost: 0,
            note: '变更推荐（' + option.groupLabel + '）：' + (option.reason || ''),
            aiEstimated: false,
            anchored: false,
            transportToNext: { mode: '', minutes: 0 },
        };

        const amapType = this.trip.preference && this.trip.preference.transport === 'driving' ? 1 : 3;
        dayOps.refreshTransports(ctx.day, amapType).then(() => {
            store.update(this.trip.id, { itinerary: this.trip.itinerary }).then(() => {
                wx.showToast({ title: '已加入行程', icon: 'success' });
                setTimeout(() => {
                    wx.navigateBack();
                }, 500);
            });
        });
    },

    goBack() {
        wx.navigateBack();
    },
});
