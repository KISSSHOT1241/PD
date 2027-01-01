const DEMO_SIGHTS = [
    { poiId: 'demo-sight-1', name: '市中心广场', type: '景点;地标', address: '演示数据：市中心', location: { lng: 116.397, lat: 39.909 }, durationRange: { min: 60, max: 180 } },
    { poiId: 'demo-sight-2', name: '老城博物馆', type: '景点;博物馆', address: '演示数据：老城区', location: { lng: 116.407, lat: 39.915 }, durationRange: { min: 120, max: 240 } },
    { poiId: 'demo-sight-3', name: '江畔夜景步道', type: '景点;夜景', address: '演示数据：滨江区', location: { lng: 116.417, lat: 39.921 }, durationRange: { min: 60, max: 120 } },
    { poiId: 'demo-sight-4', name: '环湖湿地公园', type: '景点;公园', address: '演示数据：湖区', location: { lng: 116.427, lat: 39.927 }, durationRange: { min: 120, max: 180 } },
];

const DEMO_FOODS = [
    { poiId: 'demo-food-1', name: '老字号名店', type: '餐饮;名店', address: '演示数据：老城区', location: { lng: 116.402, lat: 39.912 }, durationRange: { min: 45, max: 75 } },
    { poiId: 'demo-food-2', name: '夜市小吃街', type: '餐饮;小吃', address: '演示数据：夜市区', location: { lng: 116.412, lat: 39.918 }, durationRange: { min: 60, max: 120 } },
];

module.exports = {
    DEMO_SIGHTS,
    DEMO_FOODS,
};
