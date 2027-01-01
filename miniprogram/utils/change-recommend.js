// 变更推荐：不调高德，先由 AI 结合「前一个地点 / 当前地址 / 后一个地点」计算顺路与附近候选，
// 并给出说明（怎么顺路、距前后地点多远）；用户选定后再由推荐页向高德取回真实位置与地址。
// 分组约定：
// - along（顺路）：与前后地点同线路/位于行进路线上的地点；**当前地点附近也归为顺路**
// - nearby（附近地点）：主要在前一个或后一个地点附近（3 公里内）
// TODO 阶段 2（云服务 LLM）：buildChangePrompt 产出结构化提示词，要求返回 JSON 候选数组
//   [{ name, group:'along'|'nearby', reason, distanceText, category }]，禁止编造高德坐标。
function buildChangePrompt(params) {
    return {
        city: params.city || '',
        category: params.catLabel || '',
        transport: params.transport === 'driving' ? '驾车' : '公共交通',
        prev: params.prev ? { name: params.prev.name, address: params.prev.address || '' } : null,
        current: params.current ? { name: params.current.name, address: params.current.address || '' } : null,
        next: params.next ? { name: params.next.name, address: params.next.address || '' } : null,
        rules: [
            '只返回候选地点名称与文字说明，不返回坐标，不调用高德',
            '顺路（along）：说明怎么顺路（同一条地铁/公交线路、位于前后两点之间等）；当前地点附近归为顺路',
            '附近地点（nearby）：前一个或后一个地点附近，注明距其约多少公里（3 公里内）',
            '全部候选的类型限定为美食 / 娱乐 / 景点之一',
        ],
    };
}

function generateChangeRecommendations(params) {
    const catLabel = params.catLabel || '景点';
    const prevName = params.prev && params.prev.name ? params.prev.name : '';
    const currentName = params.current && params.current.name ? params.current.name : '';
    const nextName = params.next && params.next.name ? params.next.name : '';
    const city = params.city || '';

    // TODO 阶段 2：调用云服务 LLM（buildChangePrompt(params)），解析 JSON；
    // 失败重试 1 次，不做假生成。未接入前用下列演示候选走通整条交互链路。
    const demo = [
        {
            key: 'change-along-1',
            name: city + '沿线' + catLabel + '街区',
            group: 'along',
            reason: prevName && nextName
                ? '位于「' + prevName + '」与「' + nextName + '」之间，和前后两站在同一条公共交通线路上，中途不绕路'
                : '与前后行程在同一条公共交通线路上，顺路可达，不增加绕行',
            distanceText: '顺路 · 同线中途站',
        },
        {
            key: 'change-along-2',
            name: (currentName || prevName || city) + '旁' + catLabel + '小店',
            group: 'along',
            reason: currentName
                ? '就在当前「' + currentName + '」步行几分钟范围内，当前地点附近按顺路处理'
                : '紧邻当前所在位置，步行几分钟可达，按顺路处理',
            distanceText: '当前附近 · 3 公里内',
        },
        {
            key: 'change-nearby-1',
            name: (prevName || city) + '附近' + catLabel + '馆',
            group: 'nearby',
            reason: prevName ? '在前一个地点「' + prevName + '」附近，方便顺带逛完再出发' : '在前一个行程地点附近，方便顺带前往',
            distanceText: '前一处附近 · 约 1.2 公里（3 公里内）',
        },
        {
            key: 'change-nearby-2',
            name: (nextName || city) + '周边' + catLabel + '广场',
            group: 'nearby',
            reason: nextName ? '靠近后一个地点「' + nextName + '」，到下一站前可先经过' : '靠近后一个行程地点，提前顺路过去',
            distanceText: '后一处附近 · 约 0.8 公里（3 公里内）',
        },
    ];

    return Promise.resolve({
        data: demo.map(option => ({ ...option, category: catLabel })),
        error: null,
        demo: true,
        prompt: buildChangePrompt(params), // 阶段 2 LLM 接入时直接取用
    });
}

module.exports = {
    buildChangePrompt,
    generateChangeRecommendations,
};
