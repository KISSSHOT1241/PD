try {
  require('@tencent-ai/workbuddy-analytics').init({ applicationId: '__WORKBUDDY_APPLICATION_ID__' });
} catch (_) {}

App({
    globalData: {
        appName: 'PerfectDate',
        selectedCity: '',
    },

    onLaunch() {
        // 首次启动：写入一条两天的演示行程（只种一次）
        try {
            require('./utils/seed').ensureSeedTrip();
        } catch (e) {
            // 种子数据失败不影响使用
        }
    },
});
