const { COMMON_CITIES, CITIES } = require('../../utils/cities');

Page({
    data: {
        hot: COMMON_CITIES,
        groups: CITIES,
    },

    onLoad() {
        try {
            this._channel = this.getOpenerEventChannel();
        } catch (e) {
            this._channel = null;
        }
    },

    pickCity(event) {
        const city = event.currentTarget.dataset.city;
        if (!city) {
            return;
        }
        // 主通道：globalData 回传（create 页 onShow 消费，任何环境都可靠）
        const app = getApp();
        if (app && app.globalData) {
            app.globalData.selectedCity = city;
        }
        // 兼容通道：EventChannel（支持时也发一份）
        if (this._channel && typeof this._channel.emit === 'function') {
            try {
                this._channel.emit('citySelected', city);
            } catch (e) {
                // 忽略：globalData 已兜底
            }
        }
        wx.navigateBack();
    },
});
