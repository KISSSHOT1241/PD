// 高德 Web 服务 API 封装：前端直调 restapi.amap.com，带本地缓存（省搜索配额）。
// 使用前把 AMAP_KEY 替换为你在高德控制台拿到的 Web 服务 Key。

const AMAP_KEY = 'TODO_FILL_AMAP_KEY';

const BASE_URL = 'https://restapi.amap.com';
const CACHE_PREFIX = 'amap-cache-';
const CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 天

function isConfigured() {
    return typeof AMAP_KEY === 'string' && AMAP_KEY !== '' && AMAP_KEY.indexOf('TODO_') !== 0;
}

// 通用 GET 请求：只缓存搜索/测量类幂等查询（可缓存 = true）。
function request(path, params, cacheable) {
    const query = buildQuery(params);
    const cacheKey = CACHE_PREFIX + path + '?' + query;

    if (cacheable) {
        const cached = readCache(cacheKey);
        if (cached) {
            return Promise.resolve({ data: cached, error: null, fromCache: true });
        }
    }

    if (!isConfigured()) {
        return Promise.resolve({ data: null, error: { code: 'KEY_NOT_SET', message: '尚未配置高德 Key' } });
    }

    return new Promise(resolve => {
        wx.request({
            url: BASE_URL + path + '?' + query + '&key=' + AMAP_KEY,
            method: 'GET',
            success: response => {
                const body = response.data;
                if (!body || String(body.status) !== '1') {
                    resolve({ data: null, error: { code: 'AMAP_ERROR', message: (body && body.info) || '高德接口返回异常' } });
                    return;
                }
                if (cacheable) {
                    writeCache(cacheKey, body);
                }
                resolve({ data: body, error: null });
            },
            fail: error => {
                resolve({ data: null, error: { code: 'NETWORK', message: (error && error.errMsg) || '网络请求失败' } });
            },
        });
    });
}

// POI 关键字搜索（v3/place/text）：按城市查景点/餐饮/酒店候选。
function searchPlace(params) {
    return request('/v3/place/text', {
        keywords: params.keywords || '',
        city: params.city || '',
        types: params.types || '',
        citylimit: params.citylimit ? 'true' : 'false',
        offset: params.offset || 20,
        page: params.page || 1,
        extensions: 'base',
    }, true).then(result => {
        if (result.error) {
            return result;
        }
        const pois = (result.data.pois || []).map(poi => ({
            poiId: poi.id || '',
            name: poi.name || '',
            type: poi.type || '',
            address: poi.address || '',
            location: parseLocation(poi.location),
        }));
        return { data: pois, error: null, fromCache: result.fromCache };
    });
}

// POI 周边搜索（v3/place/around）：替换行程项时找同类候选。
function searchAround(params) {
    return request('/v3/place/around', {
        location: params.location || '',
        keywords: params.keywords || '',
        types: params.types || '',
        radius: params.radius || 3000,
        offset: params.offset || 20,
        page: params.page || 1,
    }, true).then(result => {
        if (result.error) {
            return result;
        }
        const pois = (result.data.pois || []).map(poi => ({
            poiId: poi.id || '',
            name: poi.name || '',
            type: poi.type || '',
            address: poi.address || '',
            location: parseLocation(poi.location),
        }));
        return { data: pois, error: null, fromCache: result.fromCache };
    });
}

// 距离测量（v3/distance）：估算相邻行程项转移时间，type=1 驾车 / 0 步行 / 3 公交。
function measureDistance(params) {
    return request('/v3/distance', {
        origins: params.origins || '',
        destination: params.destination || '',
        type: params.type === 0 || params.type === 3 ? String(params.type) : '1',
        strategy: '0',
    }, true).then(result => {
        if (result.error) {
            return result;
        }
        const first = (result.data.results || [])[0];
        if (!first) {
            return { data: null, error: { code: 'AMAP_EMPTY', message: '距离测量无结果' } };
        }
        return {
            data: {
                meters: Number(first.distance) || 0,
                minutes: Math.round((Number(first.duration) || 0) / 60),
            },
            error: null,
        };
    });
}

// 输入提示（v3/assistant/inputtips）：必去地点联想选点，返回真实 POI。
function inputTips(params) {
    return request('/v3/assistant/inputtips', {
        keywords: params.keywords || '',
        city: params.city || '',
        citylimit: params.citylimit ? 'true' : 'false',
    }, true).then(result => {
        if (result.error) {
            return result;
        }
        const rawTips = Array.isArray(result.data.tips) ? result.data.tips : [];
        const tips = rawTips
            .filter(tip => tip && tip.location && String(tip.location).indexOf(',') > 0)
            .map(tip => ({
                poiId: tip.id || '',
                name: tip.name || '',
                district: tip.district || '',
                address: tip.address || '',
                location: parseLocation(tip.location),
            }));
        return { data: tips, error: null, fromCache: result.fromCache };
    });
}

// 城市名 → adcode（公交路径规划需要城市编码）
function geocodeCity(params) {
    return request('/v3/geocode/geo', { address: params.address || '' }, true).then(result => {
        if (result.error) {
            return result;
        }
        const geo = (result.data.geocodes || [])[0];
        return { data: { adcode: geo ? geo.adcode || '' : '' }, error: null, fromCache: result.fromCache };
    });
}

// 驾车多方案：高德推荐 / 速度优先 / 距离优先，按耗时去重
function drivingRoutes(params) {
    const strategies = [
        { code: '0', label: '推荐路线' },
        { code: '1', label: '速度优先' },
        { code: '2', label: '距离优先' },
    ];
    return Promise.all(strategies.map(st => request('/v3/direction/driving', {
        origin: params.origin || '',
        destination: params.destination || '',
        strategy: st.code,
        extensions: 'base',
    }, true).then(result => {
        if (result.error) {
            return null;
        }
        const route = result.data.route;
        const path = route && route.paths && route.paths[0];
        const seconds = path ? Number(path.duration) || 0 : 0;
        return seconds > 0 ? { label: '驾车 · ' + st.label, minutes: Math.round(seconds / 60) } : null;
    }))).then(list => {
        const options = [];
        const seen = {};
        list.filter(Boolean).forEach(option => {
            if (!seen[option.minutes]) {
                seen[option.minutes] = true;
                options.push(option);
            }
        });
        return { data: options, error: null, fromCache: false };
    });
}

// 公交多方案：全部方案按耗时升序（对应「公共交通选时长最少」的默认口径）
function transitRoutes(params) {
    return request('/v3/direction/transit/integrated', {
        origin: params.origin || '',
        destination: params.destination || '',
        city: params.adcode || '',
        cityd: params.adcode || '',
        strategy: '0',
        extensions: 'base',
    }, true).then(result => {
        if (result.error) {
            return result;
        }
        const route = result.data.route;
        const transits = (route && route.transits) || [];
        const options = transits
            .filter(transit => transit.duration)
            .map((transit, index) => ({
                label: '公交 · 方案 ' + (index + 1),
                minutes: Math.round((Number(transit.duration) || 0) / 60),
            }))
            .filter(option => option.minutes > 0)
            .sort((left, right) => left.minutes - right.minutes)
            .slice(0, 4);
        return { data: options, error: null, fromCache: false };
    });
}

function buildQuery(params) {
    const parts = [];
    Object.keys(params || {}).forEach(key => {
        const value = params[key];
        if (value !== '' && value !== undefined && value !== null) {
            parts.push(encodeURIComponent(key) + '=' + encodeURIComponent(value));
        }
    });
    return parts.join('&');
}

function parseLocation(text) {
    const parts = String(text || '').split(',');
    return {
        lng: Number(parts[0]) || 0,
        lat: Number(parts[1]) || 0,
    };
}

function readCache(cacheKey) {
    try {
        const wrapper = wx.getStorageSync(cacheKey);
        if (wrapper && typeof wrapper === 'object' && Date.now() - wrapper.savedAt < CACHE_TTL_MS) {
            return wrapper.data;
        }
    } catch (error) {
        // 缓存读取失败不阻塞主流程
    }
    return null;
}

function writeCache(cacheKey, data) {
    try {
        wx.setStorageSync(cacheKey, { savedAt: Date.now(), data: data });
    } catch (error) {
        // 存储满等异常忽略
    }
}

module.exports = {
    isConfigured,
    searchPlace,
    searchAround,
    measureDistance,
    inputTips,
    geocodeCity,
    drivingRoutes,
    transitRoutes,
};
