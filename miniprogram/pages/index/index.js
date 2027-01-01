const { createTripStore } = require('../../utils/trip-store');

const store = createTripStore();

Page({
    data: {
        title: 'PerfectDate',
        subtitle: '城市游玩行程规划',
        viewState: 'loading',
        errorMessage: '',
        trips: [],
        expandedTripId: '',
        confirmState: null, // { title, content } 页面内确认弹层（不依赖 wx.showModal）
    },

    onLoad() {
        // 页面可能从创建页返回，用 onShow 保证列表最新
    },

    onShow() {
        this.loadTrips();
    },

    handleRetry() {
        this.loadTrips();
    },

    loadTrips() {
        this.setData({ viewState: 'loading', errorMessage: '' });

        store.list().then(result => {
            if (result.error) {
                this.setData({
                    viewState: 'error',
                    errorMessage: result.error.message || '加载失败，请稍后重试',
                });
                return;
            }

            // 创建流程中未点「确定行程」的草稿（draft）不在首页显示
            const trips = (result.data || []).filter(trip => !trip.draft).map(mapTripView);
            this.setData({
                trips: trips,
                viewState: trips.length === 0 ? 'empty' : 'ready',
            });
        });
    },

    // 点 + 直接进入创建行程（原「已有必去地点 / 自由安排」二选一已合并为同一个表单）
    openCreate() {
        wx.navigateTo({ url: '/pages/create/create' });
    },

    // 点行程卡头部：展开/收起 day 子文件夹
    toggleTrip(event) {
        const tripId = event.currentTarget.dataset.id;
        if (!tripId) {
            return;
        }
        this.setData({
            expandedTripId: this.data.expandedTripId === tripId ? '' : tripId,
        });
    },

    // 点某个 day 子项：直接进入该天的行程详情
    openTripDay(event) {
        const tripId = event.currentTarget.dataset.id;
        const dayIndex = Number(event.currentTarget.dataset.day);
        if (!tripId || Number.isNaN(dayIndex)) {
            return;
        }
        wx.navigateTo({ url: '/pages/plan/plan?id=' + tripId + '&day=' + dayIndex });
    },


    // 修改某个 day：复用创建表单（editday 模式）；已确认行程且距执行不足 3 小时时禁止
    handleEditDay(event) {
        const tripId = event.currentTarget.dataset.id;
        const dayIndex = Number(event.currentTarget.dataset.day);
        if (!tripId || Number.isNaN(dayIndex)) {
            return;
        }
        const dayOps = require('../../utils/day-ops');
        store.get(tripId).then(result => {
            if (result.error || !result.data) {
                wx.showToast({ title: '行程加载失败', icon: 'none' });
                return;
            }
            const trip = result.data;
            const day = (trip.itinerary || [])[dayIndex];
            if (!day) {
                wx.showToast({ title: '找不到该天行程', icon: 'none' });
                return;
            }
            if (dayOps.isDayFrozen(day, trip)) {
                wx.showToast({ title: '执行前 3 小时，该天已锁定修改', icon: 'none' });
                return;
            }
            wx.navigateTo({
                url: '/pages/plan/plan?id=' + tripId + '&day=' + dayIndex + '&edit=1',
            });
        });
    },

    // ---------- 页面内确认弹层 ----------

    askConfirm(title, content, onConfirm) {
        this._confirmCallback = onConfirm;
        this.setData({ confirmState: { title: title, content: content } });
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

    // 删除某个 day 子项：最后一天则删除整个行程（执行前 3 小时也可删除）
    handleDeleteDay(event) {
        const tripId = event.currentTarget.dataset.id;
        const dayIndex = Number(event.currentTarget.dataset.day);
        if (!tripId || Number.isNaN(dayIndex)) {
            return;
        }
        store.get(tripId).then(result => {
            if (result.error || !result.data) {
                wx.showToast({ title: '行程加载失败', icon: 'none' });
                return;
            }
            const trip = result.data;
            const itinerary = trip.itinerary || [];
            const isLast = itinerary.length <= 1;
            this.askConfirm(
                '删除 Day ' + (dayIndex + 1),
                isLast
                    ? '这是最后一天，删除将移除整个行程，是否继续？'
                    : '确定删除 Day ' + (dayIndex + 1) + ' 的行程？删除后不可恢复。',
                () => {
                    if (isLast) {
                        store.remove(tripId).then(removeResult => {
                            if (removeResult.error) {
                                wx.showToast({ title: removeResult.error.message || '删除失败', icon: 'none' });
                                return;
                            }
                            wx.showToast({ title: '行程已删除', icon: 'success' });
                            this.setData({ expandedTripId: '' });
                            this.loadTrips();
                        });
                        return;
                    }
                    itinerary.splice(dayIndex, 1);
                    store.update(tripId, { itinerary: itinerary, days: itinerary.length }).then(updateResult => {
                        if (updateResult.error) {
                            wx.showToast({ title: updateResult.error.message || '删除失败', icon: 'none' });
                            return;
                        }
                        wx.showToast({ title: '该天已删除', icon: 'none' });
                        this.loadTrips();
                    });
                }
            );
        });
    },

    handleDelete(event) {
        const tripId = event.currentTarget.dataset.id;
        if (!tripId) {
            return;
        }
        this.askConfirm('确认删除', '删除后不可恢复，是否继续？', () => {
            store.remove(tripId).then(removeResult => {
                if (removeResult.error) {
                    wx.showToast({ title: removeResult.error.message || '删除失败', icon: 'none' });
                    return;
                }
                wx.showToast({ title: '行程已删除', icon: 'success' });
                this.setData({ expandedTripId: '' });
                this.loadTrips();
            });
        });
    },
});

function mapTripView(trip) {
    const preference = trip.preference || {};
    let dateText = trip.startDate || '日期待定';
    if (trip.startDate && trip.endDate && trip.endDate !== trip.startDate) {
        dateText = trip.startDate + ' ~ ' + trip.endDate;
    }
    const daysList = (trip.itinerary || []).map((day, index) => ({
        key: trip.id + '-' + index,
        dayIndex: index,
        label: 'Day ' + (index + 1),
        dateText: day.date || '日期待定',
        itemsText: (day.slots || []).filter(slot => slot.item).length + ' 个安排',
    }));
    return {
        id: trip.id,
        title: trip.title || trip.city,
        city: trip.city,
        dateText: dateText,
        daysText: '共 ' + trip.days + ' 天',
        statusText: mapStatus(trip.status),
        statusKey: trip.status || 'empty',
        transportText: preference.transport === 'driving' ? '驾车' : '公交出行',
        updatedText: formatTime(trip.updatedAt),
        daysList: daysList,
    };
}

function mapStatus(status) {
    if (status === 'ready') {
        return '已生成';
    }
    if (status === 'drafting') {
        return '生成中';
    }
    if (status === 'error') {
        return '生成失败';
    }
    return '待生成';
}

function formatTime(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
        return '刚刚更新';
    }
    const pad = v => (v < 10 ? '0' + String(v) : String(v));
    return pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes());
}
