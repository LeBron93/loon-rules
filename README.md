# Loon 自用配置 / 插件

个人 Loon 插件与规则托管仓库。

## Loon/Block_HTTPDNS_Lite.lpx

HTTPDNS 拦截器**精简版**，fork 自可莉（[@luestr](https://github.com/luestr/ProxyResource)）的 `Block_HTTPDNS.lpx`，
用途不变：拦掉 App 自带的 HTTPDNS / DNS-over-HTTP 服务，让流量回到 Loon 的 DNS 框架里，
这样基于域名的去广告规则才生效。

### 为什么精简

原版 237 行里有两类规则：

| 层 | 内容 | 特点 |
|---|---|---|
| 精确层 | 67 条 `IP-CIDR …/32, REJECT, no-resolve` + 明确的 HTTPDNS 专用域名 | 只命中 HTTPDNS 服务器本身，运行开销近似为零，误杀面极窄 |
| 大锤层 | 2 条 `DOMAIN-KEYWORD httpdns/httpsdns`、4 条 `USER-AGENT "httpdns*"`、5 条裸 IP 的 `URL-REGEX`、`AND` 例外 | 每个请求都要过一遍，误杀面大；REJECT 后 App 往往不是立刻失败而是重试/超时，表现为启动慢、消息发不出 |

精简版：**完整保留精确层（66 条 IP 规则 + 63 条 DOMAIN + 10 条定向 URL-REGEX + 6 条 Rewrite）**，
删掉整个大锤层。

另外单独移除了 4 条会明显拖慢核心功能的条目：

- `dns.weixin.qq.com` / `dns.weixin.qq.com.cn` / `aedns.weixin.qq.com` —— 微信收发消息卡顿/延迟
- `hd.xiaojukeji.com` —— 滴滴冷启动慢
- `httpdns.bilivideo.com` —— B 站启动慢（B 站去广告由 `bilibili.lpx` 的 URL 规则负责，不依赖这条）
- `IP-CIDR, 186.76.76.200/32` —— 疑似 `180.76.76.200` 的笔误，保留后者

行数：237 → 184。

### 效果影响

去广告能力基本不变，因为真正干活的是 IP 精确层：

- 微博、淘宝、京东、优酷、爱奇艺、美团、B 站等广告下发域名/IP 仍然被拦
- 只有「原始域名从来没被收录过的新 HTTPDNS 服务」会漏（原本靠 KEYWORD 兜底那种）

如果发现某个 App 的广告又回来了，优先在 `[Rule]` 里补一条具体的
`DOMAIN, <它的 httpdns 域名>, REJECT`，不要退回 KEYWORD 写法。

### 使用

```ini
[Plugin]
https://raw.githubusercontent.com/<你的用户名>/<仓库名>/main/Loon/Block_HTTPDNS_Lite.lpx, enabled=true
```

替换原来那一行 `…/Lpx/Block_HTTPDNS.lpx`（建议把旧行注释掉保留，方便回滚）。
Loon 会缓存插件，改完在「插件」页面对该插件点一次更新/删除重加。

### 回滚

注释掉精简版那行，恢复原来的 `https://kelee.one/Tool/Loon/Lpx/Block_HTTPDNS.lpx` 即可。

### Credits

- 原版作者：可莉 🅥、VirgilClyne
- 原版地址：https://kelee.one/Tool/Loon/Lpx/Block_HTTPDNS.lpx

---

## Loon/Meituan.lpx

美团 / 美团外卖 App 净化插件，**从 ZenmoFeiShi 的 Quantumult X 片段移植**
（原文件：[Qx/MT.snippet](https://github.com/ZenmoFeiShi/Qx/blob/main/MT.snippet)、脚本 `MT.js`）。
脚本本体托管在本仓库：`Loon/Meituan.js`。

### 做了什么

拦截（`[Rule]`，29 条 IP-CIDR + 4 条 IP-CIDR6 + 13 条 DOMAIN + 1 条 DOMAIN-WILDCARD）：

- `shark-*.meituan.com` / `shark.dianping.com` / `shark-wm.sankuai.com` 埋点上报
- `mquic-*.meituan.com`（美团 HTTP/3 上报通道）
- `httpdns*.meituan.com`、`dnspod.meituan.httpdns.*.qcloud.com` 及对应 HTTPDNS 服务器 IP

改写（`[Script]`，11 条 `http-response`）：

| 接口 | 效果 |
|---|---|
| `apimobile…/aggroup/indexTab` | 首页 tab 去掉「视频」「小团」（保留 homepage / mine 才动手）|
| `feedguess…/lycoris/scene/…` | 信息流清空（购物车 `gwc_feed1_2265`、我的页 `personalcenter_2154`、待收货/待使用 `dsh_feed_2506`，以及其他 scene 名带 `feed` 的场景）|
| `mt-personalcenter…/usercenter/display` | 「我的」页去掉 `mine_cross_recommend` 与整个「我的服务」区块 `mine_serviceV3`（开发票/小美评审团/我的公益/员工餐/入驻美团/添加商户/工作兼职/更多工具）；「我的钱包」`mine_walletV3` 默认原样保留，只有在插件参数里打开 `walletOptimize` 开关时才清空其中的金融入口卡片 `bizEntrances` |
| `apimobile…/searchpage/defaultword` | 搜索默认词 / 热词清空 |
| `apimobile…/searchpage/hotword/…/hotrecommend/` | 热搜词条里的 V2 热词卡片 + AI 气泡清空 |
| `assistify…/assistant/getAppClientHornConfig` | AI 技能列表清空 |
| `mop…/mop/entry/shoppingCartEntry` | 购物车页 `topBannerArea` 清空 |
| `mop…/mop/entry/ordercenterUseEntry` | 订单页顶部券提示横幅 `ordercenterArea`（「神抢手免单券已到账 / 立即使用」）清空 |
| `mop…/api/entryModule/startupPicture` | 开屏图 `startupPicArea` 清空 |
| `apimobile…/aggroup/homepage/display` | 首页顶部大促/促销横幅：各模块 `proxyData.resourcesMap` 下的 `newSimplifiedPromotionArea`、`simplifiedPromotionBannerArea`、`simplifiedMainPromotionShowgroundArea`、`simplifiedSidePromotionShowgroundArea` 置空（实测内容在 `indexSimplifiedPromotion` 模块里）；模块本身、`isNewHomepage`、皮肤配置等不动 |
| `aop…/api/entry/indexLayer` | 首页入口层的小横幅 `data.resource.rulesArea` 置空（`layerArea` 不动） |

### 可选开关：钱包优化（默认关）

插件里声明了一个开关参数：

```ini
[Argument]
walletOptimize = switch,false,type=boolean,tag=钱包优化,desc=开启后清空「我的钱包」里的金融入口卡片（美团月付/借钱/备用金/额度） 钱包本身与入口链接保留
```

- 默认 `false`：钱包里的 `bizEntrances`（美团月付 / 借钱 / 我的备用金 / 可用额度）原样保留。
- 在 Loon → 插件 → 「美团 App 净化」详情页里把「钱包优化」开关打开（或者直接改插件原文的 `walletOptimize = switch,true,…`）后，重新进「我的」页就会只剩钱包入口本身，4 张金融卡片消失。
- 只删展示卡片数组，钱包标题 / `walletMainPageLink` 等其余字段不动；关回去立即恢复。

### 与 QX 原版的差异

- QX 的 `url reject` 直接换成 `[Rule]` 层的 `DOMAIN` / `IP-CIDR … no-resolve`，语义等价，不需要 MITM 解密。
- `[Mitm] hostname` 只留 6 个真正要脚本解密的主机（去掉了原片段里的 httpdns 主机，它们已在规则层 REJECT）。
- 没有加全局 `AND,((PROTOCOL,UDP),(DEST-PORT,443)),REJECT`：实测 `apimobile.meituan.com` 不带 `Alt-Svc`，不走 QUIC。
- 脚本逻辑与原版一致，只在 `console.log` 加了 `MTQX` 前缀日志（`Loon → 日志` 里能看到 `MTQX indexTab -> 已改写` 之类）。
- 信息流分支在原版的 `gwc_feed1_2265` / `personalcenter_2154` 之外多覆盖了待收货/待使用页的 `dsh_feed_2506`，并用 `scene` 名里含 `feed` 的通用规则兵底（后续新增的 feed 场景自动生效）；没有命中时不改响应。`[Script]` 正则相应放宽成整个 `lycoris/scene/`，具体清哪些由脚本里的名单决定。
- 「我的」页去掉整个「我的服务」区块（`mine_serviceV3`，含开发票、小美评审团等 8 个工具项）；「我的钱包」（含 `bizEntrances` 卡片流）不动。
- 新增订单页顶部横幅清理：`ordercenterUseEntry` 的 `ordercenterArea`（神抢手免单券到账提示横幅）置空，只删展示位，`status` 等业务字段不动。
- 新增首页横幅清理：`aggroup/homepage/display` 里 `indexSimplifiedPromotion` 模块的 `newSimplifiedPromotionArea`（实测每次刷新是 3 条 1218 大促推广位）连同它同级的三个促销 area 一并置空；另外 `aop.meituan.com/api/entry/indexLayer` 的 `rulesArea`（入口区长期常驻的小横幅）也清掉，所以为此把 `aop.meituan.com` 加进了 MITM 主机。
- 钱包优化做成了插件开关（`[Argument]` 的 `walletOptimize`，默认关），开关关着时脚本完全不碰钱包字段。
- 所有分支都是「非破坏式」：结构对不上（字段不存在或已为空）就 `$done({})` 原样放行，不会把真已清过的接口再包裹一次。

### 使用

```ini
[Plugin]
https://raw.githubusercontent.com/LeBron93/loon-rules/main/Loon/Meituan.lpx, enabled=true
```

脚本地址（插件里已写死，无需手动添加）：
`https://raw.githubusercontent.com/LeBron93/loon-rules/main/Loon/Meituan.js`

### Credits

- 原作者：TG@ZenMoFiShi（[ZenmoFeiShi/Qx](https://github.com/ZenmoFeiShi/Qx)）
- Loon 移植：本仓库
