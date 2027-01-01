# PerfectDate · 城市游玩行程规划小程序

原生微信小程序（非 Taro/uni-app），在 `miniprogram/`。当前阶段：周期 2 等**高德 Key**（`utils/amap.js` 的 `TODO_FILL_AMAP_KEY`），未填前全是演示数据。

## 先看这些

- `docs/handover.md` —— 交接文档：架构、文件地图、数据模型、12 条业务规则、待办
- `summary/` —— 全程开发总结（总览/时间线/问题修复/规则/待办，README 为入口）
- `docs/decisions-travel-planner.md` —— 产品决策及理由
- `docs/roadmap-launch.md` —— 分周期计划与出口标准

## 架构一句话

无后端：小程序前端直调高德 Web 服务（带 7 天缓存）+ 云服务 LLM（未接，规则桩）+ wx.storage 本地存储。

## 项目特有的坑（改代码前必读，细节在 handover 第六节）

- 一天 = 五时段模板（上午/午餐/下午/晚餐/晚上）；观光进 上午/下午/晚上，餐饮进 午餐/晚餐
- 时长三层：`userDurationMin`（用户，权威）> `durationMin`（AI 建议，LLM 区间取中值）> 时段跨度
- 改持续时长/时段时间**只动自己那张卡**，绝不动别的时段；冲突靠通行卡泛红 + 检查暴露
- 通行方案存在 `slot.transport`（属于间隔不属于内容），`fromUser=true` 永不被自动重算覆盖
- 检查只查：相邻时段重叠 + 间隔<通行（冲突）+ 间隔-通行<10 分钟缓冲（**仅宽松慢逛**）；时长类报警已按用户要求移除
- 确定行程前必须先检查；有警告弹「是否依旧保留」；任何内容改动重置检查状态（AI 自动优化除外）
- 距当天首个时段开始 <3 小时：该天冻结，只能删除（规则在 `utils/day-ops.js` 的 `isDayFrozen`）
- 城市只能从选择页选（`utils/cities.js`），不可手输
- 所有数据写入必须经 `utils/trip-store.js` 的 sanitize；上云只换这一层
- 高德搜索配额 5000 次/月是紧约束，新调用一律走 `utils/amap.js` 的 request 缓存

## 工作约定

- 提交被 pre-commit 钩子拒了（文件 >20KB）：照报错把文件按功能拆开再提交，不要绕过钩子
- 写新函数、新规则前，先搜项目里有没有现成的（`isDayFrozen`、`refreshTransports`、`effectiveDuration` 等都已在 day-ops 收拢，别再造第二份）
- WXML 表达式不支持函数调用/箭头函数/?.，复杂计算放 JS 里维护视图字段
- 改完跑语法校验：`node -e "new Function(require('fs').readFileSync('<文件>','utf8'))"`

## 文件规模现状（2027-01-01 交接时）

- `pages/plan/plan.js` 已拆为 mixin（plan-view/slot-ops/sheets/check/drag），主文件 13.9KB ✅
- `pages/create/create.js` 19.5KB——贴近 20KB 上限，新增大块逻辑请拆到 `create-rows.js` 等模块
- `utils/planner.js` 18KB 同样贴近上限，新规则往 `change-recommend.js` / `day-ops.js` 放
