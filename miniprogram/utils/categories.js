// 行程字段类型统一为三类：美食 / 娱乐 / 景点。
// 高德 POI 的原始类型串经此归一，保证全项目字段标签口径一致。

const ITEM_CATEGORIES = ['美食', '娱乐', '景点'];

function normalizeCategory(value) {
    const text = String(value || '');
    if (ITEM_CATEGORIES.indexOf(text) !== -1) {
        return text;
    }
    if (/餐|食|小吃|咖啡|茶|饮|饭店|酒楼|火锅|烘焙|甜品/.test(text)) {
        return '美食';
    }
    if (/娱乐|游乐|影院|电影|KTV|游戏|运动|休闲|夜生活|酒吧|剧场|演出|体验/.test(text)) {
        return '娱乐';
    }
    return '景点';
}

module.exports = {
    ITEM_CATEGORIES,
    normalizeCategory,
};
