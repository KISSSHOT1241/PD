# PerfectDate 交接文档

> 交接时间：2027-01-01。前一任：WorkBuddy（AI）。
> 读完这一份 + docs/ 下三份文档 + summary/ 总结文件夹，即可完整接管项目。
> 代码仓库：`https://github.com/KISSSHOT1241/PD.git`（main 分支，提交 `47061ee`，交接时工作区干净）。

## 一、项目是什么

城市游玩行程规划**微信小程序**（原生，非 Taro/uni-app）。核心体验：

```
选城市/日期/出发地点/必去地点 → AI 生成单城多日行程草稿（五时段模板）
→ 时段卡逐项微调（拖拽换内容/随机推荐/改时间/锁定/休息）
→ 「检查」查时间冲突与顺路 → 确定行程 → 转发/跳导航
```

自用+朋友，无自建服务器，金钱成本 ≈ 0。详见 `docs/decisions-travel-planner.md`（11+ 条决策及理由）。

## 二、当前进度（对照 docs/roadmap-launch.md 分周期表）

| 周期 | 状态 |
|---|---|
| 0 准备（高德账号/Key 已申请、小程序账号、统计） | ✅ |
| 1 核心骨架 | ✅ |
| 2 数据与 AI 生成流水线 | ⛔ **卡在：高德 Web 服务 Key 未填入代码**（用户在控制台已创建应用 wowPlan） |
| 3 微调交互 | ✅ 骨架全部完成（用户逐轮验收过） |
| 4 预检 / 5 发布 / 6 运营 | 未开始 |

**接手第一件事**：向用户要高德 Key，填入 `miniprogram/utils/amap.js` 的 `AMAP_KEY` 常量（现为 `TODO_FILL_AMAP_KEY`），并让用户在微信后台把 `https://restapi.amap.com` 加入 request 合法域名。填完所有演示数据立刻变真实数据。

## 三、架构（没有服务器！）

```
小程序前端（全部业务逻辑）
 ├─ 高德 Web 服务 API：wx.request 直调 restapi.amap.com（key 明文前置，自用可接受）
 │   POI搜索/输入提示/距离测量/驾车&公交路径规划（天气接口 M3 再补），全部带 7 天本地缓存（搜索 5000 次/月是紧约束）
 ├─ 云服务 LLM（阶段 2 接入）：免密钥调用，生成行程草稿与推荐（接入点已留桩）
 └─ wx.storage 本地存储：行程数据，单设备；trip-store 层独立封装，上云时只换这一层
```

## 四、文件地图（miniprogram/）

| 文件 | 职责 |
|---|---|
| `utils/trip-store.js` | 本地存储 CRUD + sanitize 兜底（所有数据写入必经），**上云替换点** |
| `utils/amap.js` | 高德全部接口 + 缓存；**AMAP_KEY 在这里** |
| `utils/day-template.js` | 五时段模板（上午/午餐/下午/晚餐/晚上）+ 分钟数↔HH:MM |
| `utils/planner.js` | 生成流水线：候选池→拼草稿（规则桩，LLM 接入点）；锚点/出发点解析；refreshTransports；generateRecommendations（推荐页数据源，LLM 接入点） |
| `utils/day-ops.js` | validateDay（冲突+缓冲提醒）、optimizeDay（最近邻顺路）、adaptTimesPreview（时长适配预览）、refreshTransports、effectiveDuration |
| `utils/cities.js` | 常用城市 + A-Z 分组（12306 式选择器数据） |
| `pages/index` | 我的行程：卡片 + day 子文件夹展开直达 |
| `pages/create` | 创建/修改该天（editday 模式）：城市选择器、日历组件、动态锚点/出发点列表（高德联想选点；create-rows.js 承载联想/动态行，create.js 19.5KB 贴近 20KB 上限） |
| `pages/plan` | 行程详情：地图+五时段卡+通行卡+全部微调交互+检查/确定闸门（最重的页面；plan.js 已拆为 plan-view/slot-ops/sheets/check/drag 五个 mixin，Object.assign 合并） |
| `pages/recommend` | 随机推荐独立页（类别→候选卡→点选回填） |
| `pages/city` | 12306 式城市选择 |
| `components/calendar` | 自制月历弹层（创建页选日期用） |

## 五、数据模型（务必先读）

```
Trip { id, title, city, startDate, endDate, days,
       startPoints: [ {poiId,name,address,location} ]  // 逐日出发点，短于天数沿用最后一个
       preference: { styles[], anchors: [POI对象], transport: transit|driving, pace: easy|tight }
       status: empty|drafting|ready|error
       itinerary: [ Day ] }
Day { date, start: {name,address,location,toFirstMinutes} | null,   // 当天出发点→第一站
      anchorPool: [ {key,poiId,name,address,location} ],            // 必去地点池（挂在 Day1，用户手动放置）
      slots: [ Slot ] }
Slot { slotKey (模板key或custom-时间戳), startMin, endMin,          // 时间统一分钟数
       locked: bool,        // 锁定：顺路优化与适配不动它
       rest: {startMin,endMin} | null,                              // 嵌套休息子时段
       transport: {mode,minutes,label,fromUser} | null,             // 通行方案（属于间隔不属于内容！fromUser 永不被自动重算覆盖）
       item: Item | null }
Item { poiId, name, type, location{lng,lat,address},
       durationMin: AI建议时长（LLM区间取中值）, userDurationMin: 用户持续时长（权威，>0 时生效）,
       cost, note, aiEstimated, anchored }
```

## 六、关键业务规则（改代码前必读，都是用户逐条拍板的）

1. **五时段模板**固定（09-11/12-13/14-17/18-19/19:30-21:30），观光池进上午/下午/晚上，餐饮池进午餐/晚餐；锚点不自动排入，进 Day1 anchorPool 用户手动放置（拖拽或点选两步）。
2. **时长语义**：用户持续时长（userDurationMin）> AI 建议时长（durationMin，LLM 区间取中值）> 时段跨度兜底。卡片黄徽标显示「持续 X / 时段 Y」。
3. **持续时长与时段时间联动但只动自己**：±15 分 → 本卡结束时间 = 开始 + 时长；**绝不顺延其他时段**；与其他时段的冲突由通行卡泛红暴露。
4. **通行卡**：两时段之间显示「间隔 X · 通行约 Y（方案标签）」；间隔 < 通行 → 前后时段卡+通行卡三者泛红。点通行卡 → 高德拉路线方案（公交=耗时升序前 4；驾车=推荐/速度优先/距离优先去重），用户手选后 fromUser=true 永不被覆盖。每天第一张卡上方还有「出发点→第一站」通行卡（间隔无穷）。
5. **检查职责（收窄后的最终版）**：只查 ①相邻时段重叠 ②间隔<通行（冲突，全模式）③间隔−通行<10 分钟缓冲提醒（**仅宽松慢逛**）。时长类报警已按用户要求移除。报告后选项只有「AI 自动优化」+「重新检查」。
6. **确定行程闸门**：未检查置灰；有警告 → 弹「检查未通过，是否依旧保留？」；任何内容改动（AI 优化除外）都会重置检查状态。
7. **按内容适配时长**：预览 diff（锁定项不动、不越下一锁定时段）→ 用户确认才应用。
8. **冻结**：距当天首个时段开始 <3h → 隐藏修改按钮、saveAndRefresh 拒绝并从存储回读，仅可删除该天。
9. **editday（修改该天）**：复用创建表单，日期固定该天、数据预填；提交只生成草稿，弹「确定覆盖该天行程？」确认才落库——未确认原计划保留。
10. **删除该天**：最后一天 = 删整个行程。
11. **城市只能选不能输**：12306 式选择页（常用置顶 + A-Z），EventChannel 回传。
12. **AI 建议时长必须是具体数值**：LLM 返回 durationRange{min,max} 取中值（阶段 2 提示词要求）。

## 七、待办清单（按序）

1. ⛔ 高德 Key 填入 + 合法域名（周期 2 第一项）
2. M2：云服务 LLM 接入——替换 `planner.js` 的规则桩（generateDraft）与 `generateRecommendations`（提示词要求：坐标必须来自候选池防幻觉；时长给区间取中值；JSON 结构化输出；失败重试 1 次不做假生成）；6 轮质量实测
3. M3 剩余：转发卡片（onShareAppMessage，注意：本地存储下朋友看不到你的行程，V1 分享=带城市参数一键创建同款）、天气展示、真机回归、空态文案
4. M4 预检：真机全流程、朋友试用、配额复核、隐私指引
5. M5 发布：WorkBuddy 预览面板「分享」→ 绑定 → 上传提审（个人主体工具类目，审核 1~7 天）
6. M6：数据上云（trip-store 换云端表，页面零改动）、提示词迭代

## 八、已知技术债 / 坑

- 顺路优化用经纬度曼哈顿近似，非真实路网；拖拽无自动让位重排（位置交换制）
- 检查只针对当前 activeDay；确定行程是 trip 级——多天行程需逐天检查（用户未提出异议）
- 旧版数据结构（items 数组、startDay1/startDaily）兼容读取，但建议在预览里删旧建新
- 高德 key 前端明文（自用决策）；泄露就去控制台重生成
- 推荐页/生成在无 Key 时全部降级为演示或报错，属预期行为

## 九、文档索引

- `docs/decisions-travel-planner.md`——全部产品决策及理由（grill 产物）
- `docs/roadmap-launch.md`——分周期计划表（周期 0~6，含出口标准）
- `summary/`——全程开发总结（README 入口：01 总览 / 02 时间线 / 03 问题与修复 / 04 核心规则 / 05 待办）
- `.workbuddy/memory/2026-12-31.md`、`2027-01-01.md`——逐日开发日志（每轮改动都有记录）

## 十、交接确认单

- [ ] 高德 Key 已拿到并填入 amap.js
- [ ] request 合法域名已配
- [ ] 真机跑通：创建→生成→微调→检查→确定→跳导航
- [ ] 云服务 LLM 开通并替换规则桩
- [ ] 朋友试用反馈收集
- [ ] 提审发布
