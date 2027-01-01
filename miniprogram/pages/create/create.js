const { createTripStore } = require('../../utils/trip-store');
const { generateDraft } = require('../../utils/planner');
const dayOps = require('../../utils/day-ops');
const amap = require('../../utils/amap');

const store = createTripStore();
const createRows = require('./create-rows');

const STYLE_OPTIONS = ['文化古迹', '美食', '亲子', '打卡拍照', '休闲放松', '夜生活'];
const TODAY = buildToday();

Page(Object.assign({}, createRows, {
    data: {
        mode: 'new', // new: 新建（必去地点可选）；editday: 修改某一天
        tripTitle: '',
        city: '',
        editLockedCity: false,
        startDate: TODAY,
        endDate: TODAY,
        calendarVisible: false,
        calendarTarget: 'start',
        calendarValue: TODAY,
        calendarMin: TODAY,
        rangeDaysText: '共 1 天',
        styles: STYLE_OPTIONS.map(name => ({ name: name, active: name === '文化古迹' || name === '美食' })),
        selectedStyles: ['文化古迹', '美食'],
        transport: 'transit',
        pace: 'easy',
        anchors: [], // 默认 0 个必去地点，点「+ 添加地点」才出现输入框
        startPoints: [{ key: 's-1', value: '', picked: null, time: '', tips: [] }],
        dayCap: 1,
        formError: '',
        submitting: false,
        confirmState: null, // { title, content, confirmText, cancelText } 页面内确认弹层
        prefSheetVisible: false, // 底部「旅行偏好」面板是否展开（新建模式点「一键生成」时拉起）
        scrollTop: 0, // 控制表单 scroll-view 回到最上方（行程名字/城市处）
    },

    onLoad(options) {
        if (options && options.mode === 'editday') {
            this.setData({ mode: 'editday', editLockedCity: true });
            wx.setNavigationBarTitle({ title: '修改该天行程' });
            this.loadEditDay(options.tripId || '', Number(options.day) || 0);
            return;
        }
        this.setData({ mode: 'new' });
        wx.setNavigationBarTitle({ title: '创建行程' });
    },

    onShow() {
        // 城市选择页通过 globalData 回传（不依赖 EventChannel，任何环境都能生效）
        const app = getApp();
        const picked = app && app.globalData ? app.globalData.selectedCity : '';
        if (picked) {
            app.globalData.selectedCity = '';
            this.setData({ city: picked, formError: '' });
        }
    },

    // 修改某一天：复用创建表单，日期固定为该天，出发地点预填当天出发点
    loadEditDay(tripId, dayIndex) {
        store.get(tripId).then(result => {
            if (result.error) {
                wx.showToast({ title: result.error.message || '行程加载失败', icon: 'none' });
                setTimeout(() => wx.navigateBack(), 600);
                return;
            }
            const trip = result.data;
            const day = (trip.itinerary || [])[dayIndex];
            if (!day) {
                wx.showToast({ title: '找不到该天行程', icon: 'none' });
                setTimeout(() => wx.navigateBack(), 600);
                return;
            }
            if (dayOps.isDayFrozen(day, trip)) {
                wx.showToast({ title: '执行前 3 小时，该天已锁定修改', icon: 'none' });
                setTimeout(() => wx.navigateBack(), 600);
                return;
            }

            this._editCtx = { trip: trip, dayIndex: dayIndex, day: day };
            const dayStart = day.start && day.start.name
                ? { poiId: '', name: day.start.name, address: day.start.address || '', location: day.start.location || { lng: 0, lat: 0 } }
                : null;
            const anchors = (trip.preference && trip.preference.anchors) || [];

            this.setData({
                city: trip.city,
                startDate: day.date || TODAY,
                endDate: day.date || TODAY,
                rangeDaysText: '修改第 ' + (dayIndex + 1) + ' 天（共 1 天）',
                tripTitle: trip.title || '',
                anchors: anchors.length > 0
                    ? anchors.map((anchor, index) => ({
                        key: 'a-' + index + '-' + Date.now(),
                        value: '',
                        picked: { poiId: anchor.poiId, name: anchor.name, district: '', address: anchor.address || '', location: anchor.location },
                        time: anchor.time || '',
                        tips: [],
                    }))
                    : [],
                startPoints: [{
                    key: 's-edit-' + Date.now(),
                    value: '',
                    picked: dayStart ? {
                        poiId: dayStart.poiId,
                        name: dayStart.name,
                        district: '',
                        address: dayStart.address || '',
                        location: dayStart.location,
                    } : null,
                    time: dayStart && dayStart.time ? dayStart.time : '',
                    tips: [],
                }],
                styles: STYLE_OPTIONS.map(name => ({
                    name: name,
                    active: (trip.preference && trip.preference.styles || []).indexOf(name) !== -1,
                })),
                selectedStyles: (trip.preference && trip.preference.styles || []).slice(0, 3),
                transport: trip.preference && trip.preference.transport === 'driving' ? 'driving' : 'transit',
                pace: trip.preference && trip.preference.pace === 'tight' ? 'tight' : 'easy',
                dayCap: 1,
            });
        });
    },


    handleTitleInput(event) {
        this.setData({ tripTitle: event.detail.value });
    },

    openCityPicker() {
        if (this.data.mode === 'editday') {
            return; // 修改某天时不允许改城市
        }
        wx.navigateTo({
            url: '/pages/city/city',
            fail: err => {
                wx.showToast({
                    title: '打开城市选择失败：' + (err && err.errMsg ? err.errMsg : '未知错误'),
                    icon: 'none',
                });
            },
        });
    },

    // ---------- 日历选日期 ----------

    openStartCalendar() {
        this.setData({
            calendarTarget: 'start',
            calendarValue: this.data.startDate,
            calendarMin: TODAY,
            calendarVisible: true,
        });
    },

    openEndCalendar() {
        this.setData({
            calendarTarget: 'end',
            calendarValue: this.data.endDate,
            calendarMin: this.data.startDate,
            calendarVisible: true,
        });
    },

    closeCalendar() {
        this.setData({ calendarVisible: false });
    },

    onCalendarSelect(event) {
        const date = event.detail.date;
        let startDate = this.data.startDate;
        let endDate = this.data.endDate;
        if (this.data.calendarTarget === 'start') {
            startDate = date;
            if (endDate < startDate) {
                endDate = startDate;
            }
        } else {
            endDate = date < startDate ? startDate : date;
        }

        const cap = Math.max(1, Math.min(30, daysBetween(startDate, endDate)));
        const patch = {
            startDate: startDate,
            endDate: endDate,
            calendarVisible: false,
            rangeDaysText: '共 ' + cap + ' 天',
            dayCap: cap,
        };
        if (this.data.startPoints.length > cap) {
            patch.startPoints = this.data.startPoints.slice(0, cap);
        }
        this.setData(patch);
        this.setData({ calendarVisible: false });
    },

    toggleStyle(event) {
        const style = event.currentTarget.dataset.style;
        const selected = this.data.selectedStyles.slice();
        const index = selected.indexOf(style);
        if (index === -1) {
            if (selected.length >= 3) {
                this.setData({ formError: '最多选择 3 个偏好' });
                wx.showToast({ title: '最多选择 3 个偏好', icon: 'none' });
                return;
            }
            selected.push(style);
        } else {
            selected.splice(index, 1);
        }
        this.setData({
            selectedStyles: selected,
            styles: STYLE_OPTIONS.map(name => ({ name: name, active: selected.indexOf(name) !== -1 })),
            formError: '',
        });
    },

    pickTransport(event) {
        this.setData({ transport: event.currentTarget.dataset.value === 'driving' ? 'driving' : 'transit' });
    },

    pickPace(event) {
        this.setData({ pace: event.currentTarget.dataset.value === 'tight' ? 'tight' : 'easy' });
    },

    // 主按钮「一键生成」：新建模式从底部拉起旅行偏好面板，不直接提交；修改某天直接走提交（弹层确认覆盖）
    handlePrimaryTap() {
        if (this.data.mode === 'editday') {
            this.handleSubmit();
            return;
        }
        this.openPrefSheet();
    },

    // ---------- 底部「旅行偏好」面板 ----------

    openPrefSheet() {
        this.setData({ prefSheetVisible: true, formError: '' });
    },

    closePrefSheet() {
        this.setData({ prefSheetVisible: false });
    },

    // 面板「确定」：关闭面板并直接走一键生成提交
    confirmPrefSheet() {
        this.setData({ prefSheetVisible: false });
        this.handleSubmit(false);
    },

    preventTouchMove() {
        // 遮罩/面板上拦截 touchmove，避免底层页面跟随滚动
    },

    // 自由设计：复用同一张表单，校验后不弹旅行偏好，直接进入三张空白时段卡的编辑页
    openFreeDesign() {
        this.handleSubmit(true);
    },

    // 表单校验失败：报错显示在表单顶部，并强制把页面滑回最上方（行程名字/城市处）
    showFormError(message) {
        this.setData({ formError: message });
        wx.showToast({ title: message, icon: 'none', duration: 5000 });

        // 通道 1：scroll-view 的 scroll-top 需要值变化才触发；轮换非零值再回 0，避免被渲染合并
        this._scrollKick = (this._scrollKick || 0) + 1;
        this.setData({ scrollTop: 2 + (this._scrollKick % 3) });
        setTimeout(() => {
            this.setData({ scrollTop: 0 });
        }, 120);

        // 通道 2：页面级 / 预览卡兼容回顶（见文件底部 scrollToTopCompat）
        scrollToTopCompat();
        setTimeout(scrollToTopCompat, 150);
    },

    handleSubmit(isFreeDesign) {
        const freeDesign = Boolean(isFreeDesign);
        if (this.data.submitting) {
            return;
        }
        if (this.data.mode === 'editday') {
            this.submitEditDay();
            return;
        }

        const title = (this.data.tripTitle || '').trim();
        if (title === '') {
            this.showFormError('请填写行程名字');
            return;
        }

        const city = (this.data.city || '').trim();
        if (city === '') {
            this.showFormError('请选择想去的城市');
            return;
        }

        const days = daysBetween(this.data.startDate, this.data.endDate);
        if (!Number.isFinite(days) || days < 1 || days > 30) {
            this.showFormError('请把行程定在 1~30 天内');
            return;
        }

        // 必去地点改为可选：填了就用，不填则 AI 自由安排；带时间的会在生成时自动排入对应时段
        const anchors = [];
        this.data.anchors.forEach(anchor => {
            if (anchor.picked) {
                anchors.push({
                    poiId: anchor.picked.poiId,
                    name: anchor.picked.name,
                    address: anchor.picked.address,
                    location: anchor.picked.location,
                    time: anchor.time || '',
                });
                return;
            }
            const text = (anchor.value || '').trim();
            if (text !== '') {
                anchors.push({ poiId: '', name: text, address: '', location: { lng: 0, lat: 0 }, time: anchor.time || '' });
            }
        });

        this.setData({ submitting: true, formError: '' });

        store.create({
            title: title,
            city: city,
            draft: true, // 创建流程中的草稿：首页不显示，点「确定行程」后才正式进入首页
            freeDesign: freeDesign, // true=自由设计（3 张空白时段卡）；false=一键生成
            startDate: this.data.startDate,
            endDate: this.data.endDate,
            days: days,
            styles: this.data.selectedStyles,
            anchors: anchors,
            startPoints: this.data.startPoints.map(sp => {
                if (sp.picked) {
                    return {
                        poiId: sp.picked.poiId,
                        name: sp.picked.name,
                        address: sp.picked.address,
                        location: sp.picked.location,
                        time: sp.time || '',
                    };
                }
                const text = (sp.value || '').trim();
                return text === '' ? null : { poiId: '', name: text, address: '', location: { lng: 0, lat: 0 }, time: sp.time || '' };
            }).filter(Boolean),
            transport: this.data.transport,
            pace: this.data.pace,
        }).then(result => {
            if (result.error) {
                this.showFormError(result.error.message || '创建失败，请稍后重试');
                this.setData({ submitting: false });
                return;
            }
            wx.navigateTo({ url: '/pages/plan/plan?id=' + result.data.id + '&edit=1' });
            this.setData({ submitting: false });
        });
    },

    // 修改某天提交：只重新生成该天草稿，弹窗确认覆盖；未确认则原计划保留
    submitEditDay() {
        const ctx = this._editCtx;
        if (!ctx) {
            return;
        }
        const startPoints = this.data.startPoints.map(sp => {
            if (sp.picked) {
                return {
                    poiId: sp.picked.poiId,
                    name: sp.picked.name,
                    address: sp.picked.address,
                    location: sp.picked.location,
                    time: sp.time || '',
                };
            }
            const text = (sp.value || '').trim();
            return text === '' ? null : { poiId: '', name: text, address: '', location: { lng: 0, lat: 0 }, time: sp.time || '' };
        }).filter(Boolean);

        const anchors = [];
        this.data.anchors.forEach(anchor => {
            if (anchor.picked) {
                anchors.push({
                    poiId: anchor.picked.poiId,
                    name: anchor.picked.name,
                    address: anchor.picked.address,
                    location: anchor.picked.location,
                    time: anchor.time || '',
                });
                return;
            }
            const text = (anchor.value || '').trim();
            if (text !== '') {
                anchors.push({ poiId: '', name: text, address: '', location: { lng: 0, lat: 0 }, time: anchor.time || '' });
            }
        });

        this.setData({ submitting: true, formError: '' });

        const editTrip = {
            ...ctx.trip,
            days: 1,
            startDate: ctx.day.date,
            endDate: ctx.day.date,
            preference: {
                styles: this.data.selectedStyles,
                anchors: anchors,
                transport: this.data.transport === 'driving' ? 'driving' : 'transit',
                pace: this.data.pace === 'tight' ? 'tight' : 'easy',
            },
            startPoints: startPoints,
        };

        generateDraft(editTrip).then(result => {
            this.setData({ submitting: false });
            if (result.error || !result.data || result.data.length === 0) {
                this.showFormError(result.error ? result.error.message : '生成失败，请重试');
                return;
            }
            const newDay = result.data[0];

            this.askConfirm({
                title: '确定覆盖该天行程？',
                content: 'Day ' + (ctx.dayIndex + 1) + ' 的原计划将被替换，未确认前原计划保留。',
                confirmText: '确定覆盖',
                cancelText: '保留原计划',
                onConfirm: () => {
                    const day = this._editCtx.day;
                    day.slots = newDay.slots;
                    day.start = newDay.start;
                    store.update(ctx.trip.id, { itinerary: this._editCtx.trip.itinerary }).then(() => {
                        wx.showToast({ title: '该天行程已更新', icon: 'success' });
                        setTimeout(() => wx.navigateBack(), 500);
                    });
                },
            });
        });
    },

    // ---------- 页面内确认弹层（不依赖 wx.showModal）----------

    askConfirm(opts) {
        const options = opts || {};
        this._confirmCallback = options.onConfirm || null;
        this.setData({
            confirmState: {
                title: options.title || '',
                content: options.content || '',
                confirmText: options.confirmText || '确定',
                cancelText: options.cancelText || '取消',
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
}));

// 回顶兼容：真机/开发者工具走 wx.pageScrollTo；WorkBuddy 预览卡是 Web 渲染，
// 需要直接把页面与所有可滚动容器的 scrollTop 置 0（原生小程序里 window/document 不存在，自动跳过）。
function scrollToTopCompat() {
    try {
        if (typeof wx !== 'undefined' && typeof wx.pageScrollTo === 'function') {
            wx.pageScrollTo({ scrollTop: 0, duration: 200, fail: () => {} });
        }
    } catch (e) {
        // 忽略
    }
    try {
        if (typeof window !== 'undefined') {
            if (typeof window.scrollTo === 'function') {
                window.scrollTo(0, 0);
            }
            if (typeof document !== 'undefined') {
                const nodes = document.querySelectorAll ? document.querySelectorAll('*') : [];
                for (let i = 0; i < nodes.length; i += 1) {
                    if (nodes[i] && nodes[i].scrollTop > 0) {
                        nodes[i].scrollTop = 0;
                    }
                }
            }
        }
    } catch (e) {
        // 忽略
    }
}

function buildToday() {
    const date = new Date();
    const pad = value => (value < 10 ? '0' + String(value) : String(value));
    return String(date.getFullYear()) + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate());
}

function daysBetween(startText, endText) {
    const start = new Date(String(startText || '').replace(/-/g, '/'));
    const end = new Date(String(endText || '').replace(/-/g, '/'));
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) {
        return 1;
    }
    return Math.round((end.getTime() - start.getTime()) / 86400000) + 1;
}