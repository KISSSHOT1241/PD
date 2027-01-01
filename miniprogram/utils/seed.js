// 首次启动种子数据：在首页放一条两天的成都演示行程（已生成、未确认），
// 方便直接体验「查看行程 / 修改该天 / 删除该天 / 检查」等交互。
// 只种一次（FLAG_KEY 标记），用户删掉后不会再复活。

const STORAGE_KEY = 'perfectdate-trips';
const FLAG_KEY = 'perfectdate-seed-v1';

function item(poiId, name, type, lng, lat, address, durationMin) {
    return {
        poiId: poiId,
        name: name,
        type: type,
        location: { lng: lng, lat: lat, address: address },
        durationMin: durationMin,
        userDurationMin: 0,
        cost: 0,
        note: '演示行程数据',
        aiEstimated: false,
        anchored: false,
        transportToNext: { mode: '', minutes: 0 },
    };
}

function slot(slotKey, startMin, endMin, content, transport) {
    return {
        slotKey: slotKey,
        startMin: startMin,
        endMin: endMin,
        locked: false,
        transport: transport || null,
        rest: null,
        item: content,
    };
}

function transit(minutes) {
    return { mode: 'transit', minutes: minutes, label: '公交', fromUser: false };
}

function buildSeedTrip() {
    const now = Date.now();
    const startPoint = {
        poiId: '',
        name: '成都东站',
        address: '成华区邛崃山路333号',
        location: { lng: 104.141, lat: 30.630 },
    };
    const day1 = {
        date: '2027-01-02',
        start: {
            name: startPoint.name,
            address: startPoint.address,
            location: startPoint.location,
            toFirstMinutes: 25,
        },
        anchorPool: [],
        slots: [
            slot('morning', 540, 660, item('seed-d1-1', '宽窄巷子', '景点', 104.053, 30.669, '青羊区金河路口宽窄巷子', 120), transit(12)),
            slot('lunch', 720, 780, item('seed-d1-2', '奎星楼街小吃', '美食', 104.050, 30.671, '青羊区奎星楼街', 60), transit(25)),
            slot('afternoon', 840, 1020, item('seed-d1-3', '武侯祠', '景点', 104.044, 30.643, '武侯区武侯祠大街231号', 120), transit(20)),
            slot('dinner', 1080, 1140, item('seed-d1-4', '玉林串串香', '美食', 104.064, 30.630, '武侯区玉林路', 60), transit(18)),
            slot('evening', 1170, 1290, item('seed-d1-5', '锦里古街', '景点', 104.043, 30.641, '武侯区武侯祠大街231号附1号', 90), null),
        ],
    };
    const day2 = {
        date: '2027-01-03',
        start: {
            name: startPoint.name,
            address: startPoint.address,
            location: startPoint.location,
            toFirstMinutes: 40,
        },
        anchorPool: [],
        slots: [
            slot('morning', 540, 660, item('seed-d2-1', '成都大熊猫繁育研究基地', '景点', 104.145, 30.733, '成华区熊猫大道1375号', 120), transit(35)),
            slot('lunch', 720, 780, item('seed-d2-2', '建设路小吃街', '美食', 104.104, 30.666, '成华区建设路', 60), transit(20)),
            slot('afternoon', 840, 1020, item('seed-d2-3', '杜甫草堂', '景点', 104.028, 30.660, '青羊区青华路37号', 150), transit(22)),
            slot('dinner', 1080, 1140, item('seed-d2-4', '春熙路老火锅', '美食', 104.081, 30.657, '锦江区春熙路', 60), transit(15)),
            slot('evening', 1170, 1290, item('seed-d2-5', '太古里夜景', '景点', 104.083, 30.654, '锦江区中纱帽街8号', 60), null),
        ],
    };

    return {
        id: 'seed-' + now,
        title: '成都周末两日游',
        city: '成都',
        cityCode: '',
        startDate: '2027-01-02',
        endDate: '2027-01-03',
        days: 2,
        startPoints: [startPoint],
        preference: {
            styles: ['文化古迹', '美食'],
            anchors: [],
            transport: 'transit',
            pace: 'easy',
        },
        status: 'ready',
        confirmed: false,
        itinerary: [day1, day2],
        createdAt: now,
        updatedAt: now,
    };
}

function ensureSeedTrip() {
    try {
        if (wx.getStorageSync(FLAG_KEY)) {
            return false;
        }
        const stored = wx.getStorageSync(STORAGE_KEY);
        const trips = Array.isArray(stored) ? stored : [];
        trips.unshift(buildSeedTrip());
        wx.setStorageSync(STORAGE_KEY, trips);
        wx.setStorageSync(FLAG_KEY, 1);
        return true;
    } catch (e) {
        return false;
    }
}

module.exports = {
    ensureSeedTrip,
    buildSeedTrip,
};
