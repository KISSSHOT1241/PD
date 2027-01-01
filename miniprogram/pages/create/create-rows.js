const amap = require('../../utils/amap');

const ANCHOR_MAX = 5;
const TIPS_DEBOUNCE_MS = 300;

module.exports = {
    handleStartInput(event) {
        const startKey = event.currentTarget.dataset.key;
        const value = event.detail.value;
        const startPoints = this.data.startPoints.map(sp => {
            if (sp.key !== startKey) {
                return sp;
            }
            return { ...sp, value: value, picked: null, tips: [] };
        });
        this.setData({ startPoints: startPoints, formError: '' });

        if (this._startTipsTimer) {
            clearTimeout(this._startTipsTimer);
        }
        this._startTipsTimer = setTimeout(() => {
            this.fetchStartTips(startKey, value);
        }, TIPS_DEBOUNCE_MS);
    },

    fetchStartTips(startKey, value) {
        const text = (value || '').trim();
        if (text === '') {
            return;
        }
        amap.inputTips({
            keywords: text,
            city: this.data.city || '',
            citylimit: false,
        }).then(result => {
            if (result.error) {
                return;
            }
            const startPoints = this.data.startPoints.map(sp => {
                if (sp.key !== startKey || sp.picked !== null || (sp.value || '').trim() !== text) {
                    return sp;
                }
                return { ...sp, tips: result.data.slice(0, 6) };
            });
            this.setData({ startPoints: startPoints });
        });
    },

    startPick(event) {
        const startKey = event.currentTarget.dataset.key;
        const tipIndex = Number(event.currentTarget.dataset.index) || 0;
        const startPoints = this.data.startPoints.map(sp => {
            if (sp.key !== startKey) {
                return sp;
            }
            const tip = sp.tips[tipIndex];
            if (!tip) {
                return sp;
            }
            return {
                ...sp,
                picked: { poiId: tip.poiId, name: tip.name, district: tip.district, address: tip.address, location: tip.location },
                tips: [],
            };
        });
        this.setData({ startPoints: startPoints });
    },

    removeStartRow(event) {
        const startKey = event.currentTarget.dataset.key;
        const startPoints = this.data.startPoints.filter(sp => sp.key !== startKey);
        this.setData({ startPoints: startPoints });
    },

    addStartPoint() {
        const cap = this.data.dayCap;
        if (this.data.startPoints.length >= cap) {
            wx.showToast({ title: '出发地点数量不能超过天数（' + cap + ' 天）', icon: 'none' });
            return;
        }
        const startPoints = this.data.startPoints.concat([{
            key: 's-' + (this.data.startPoints.length + 1) + '-' + Date.now(),
            value: '',
            picked: null,
            time: '',
            tips: [],
        }]);
        this.setData({ startPoints: startPoints });
    },

    // 出发时间（可选，精确到时分）：写入 day.start.time，详情页显示预计到达第一站时间
    startTimeChange(event) {
        const startKey = event.currentTarget.dataset.key;
        const value = event.detail.value || '';
        const startPoints = this.data.startPoints.map(sp => {
            if (sp.key !== startKey) {
                return sp;
            }
            return { ...sp, time: value };
        });
        this.setData({ startPoints: startPoints });
    },

    clearStartTime(event) {
        const startKey = event.currentTarget.dataset.key;
        const startPoints = this.data.startPoints.map(sp => {
            if (sp.key !== startKey) {
                return sp;
            }
            return { ...sp, time: '' };
        });
        this.setData({ startPoints: startPoints });
    },


    handleAnchorInput(event) {
        const anchorKey = event.currentTarget.dataset.key;
        const value = event.detail.value;
        const anchors = this.data.anchors.map(anchor => {
            if (anchor.key !== anchorKey) {
                return anchor;
            }
            return { ...anchor, value: value, picked: null, tips: [] };
        });
        this.setData({ anchors: anchors, formError: '' });

        // 防抖联想：300ms 后请求高德输入提示
        if (this._tipsTimer) {
            clearTimeout(this._tipsTimer);
        }
        this._tipsTimer = setTimeout(() => {
            this.fetchAnchorTips(anchorKey, value);
        }, TIPS_DEBOUNCE_MS);
    },

    fetchAnchorTips(anchorKey, value) {
        const text = (value || '').trim();
        if (text === '') {
            return;
        }
        amap.inputTips({
            keywords: text,
            city: this.data.city || '',
            citylimit: false,
        }).then(result => {
            if (result.error) {
                return;
            }
            const anchors = this.data.anchors.map(anchor => {
                if (anchor.key !== anchorKey || anchor.picked !== null) {
                    return anchor;
                }
                // 输入已变就不回填旧联想
                if ((anchor.value || '').trim() !== text) {
                    return anchor;
                }
                return { ...anchor, tips: result.data.slice(0, 6) };
            });
            this.setData({ anchors: anchors });
        });
    },

    anchorPick(event) {
        const anchorKey = event.currentTarget.dataset.key;
        const tipIndex = Number(event.currentTarget.dataset.index) || 0;
        const anchors = this.data.anchors.map(anchor => {
            if (anchor.key !== anchorKey) {
                return anchor;
            }
            const tip = anchor.tips[tipIndex];
            if (!tip) {
                return anchor;
            }
            return {
                ...anchor,
                picked: {
                    poiId: tip.poiId,
                    name: tip.name,
                    district: tip.district,
                    address: tip.address,
                    location: tip.location,
                },
                tips: [],
            };
        });
        this.setData({ anchors: anchors });
    },

    removeAnchorRow(event) {
        const anchorKey = event.currentTarget.dataset.key;
        const anchors = this.data.anchors.filter(anchor => anchor.key !== anchorKey);
        this.setData({ anchors: anchors });
    },

    addAnchor() {
        if (this.data.anchors.length >= ANCHOR_MAX) {
            wx.showToast({ title: '最多添加 ' + ANCHOR_MAX + ' 个必去地点', icon: 'none' });
            return;
        }
        const anchors = this.data.anchors.concat([{
            key: 'a-' + (this.data.anchors.length + 1) + '-' + Date.now(),
            value: '',
            picked: null,
            time: '',
            tips: [],
        }]);
        this.setData({ anchors: anchors });
    },

    // 必去地点时间（可选，精确到时分）：生成时按该时间自动安排到当天对应时段
    anchorTimeChange(event) {
        const anchorKey = event.currentTarget.dataset.key;
        const value = event.detail.value || '';
        const anchors = this.data.anchors.map(anchor => {
            if (anchor.key !== anchorKey) {
                return anchor;
            }
            return { ...anchor, time: value };
        });
        this.setData({ anchors: anchors });
    },

    clearAnchorTime(event) {
        const anchorKey = event.currentTarget.dataset.key;
        const anchors = this.data.anchors.map(anchor => {
            if (anchor.key !== anchorKey) {
                return anchor;
            }
            return { ...anchor, time: '' };
        });
        this.setData({ anchors: anchors });
    },

};
