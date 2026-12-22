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

改写（`[Script]`，13 条 `http-response`）：

| 接口 | 效果 |
|---|---|
| `apimobile…/aggroup/indexTab` | 首页 tab 去掉「视频」「小团」（保留 homepage / mine 才动手）|
| `feedguess…/lycoris/scene/…` | 信息流清空（购物车 `gwc_feed1_2265`、我的页 `personalcenter_2154`、待收货/待使用 `dsh_feed_2506`，以及其他 scene 名带 `feed` 的场景）|
| `feedguess…/group/v2/recommend/homepage/city/…` | 首页「猜你喜欢」信息流清空：`data` / `topData` / `bottomData` 清成空数组、`bottom` 置 `true`，再写 `ext.forbidByExp=true` 做生效标记（`title`、`feedStyle`、`apiKey` 等字段保留）|
| `wmapi-mt…/mtapi/v6/home/feeds/tabs` | 首页下半部分的外卖商家卡片流：`data.module_list` 清空，`json_data.page.has_next_page` / `has_fallback_card` 置 `false`，频道 tab `module_tabs` 与筛选栏原样保留 |
| `wmapi-mt…/mtapi/v6/home/feeds/rcmdboard` | 首页横排双窗推荐位（拼好饭精选等）：只删 `module_id` 以 `rcmd_` 开头的模块，热词 `wm_home_head_hot_search`、分类 `wm_home_head_poi_category`、快捷栏 `home_little_fast_bar_component` 保留 |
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

---

## Loon/LuckinCoffee.lpx

**瑞幸咖啡**（`com.bjlc.luckycoffee`；抓包请求头里的 `appkey: LUCKIN_IOS`、`AppId: LUCKIN_IOS`、响应头 `Luckin-ETag`、图片全在 `*.luckincoffeecdn.com`）App 净化插件，精简**首页**与**我的页**。
脚本本体托管在本仓库：`Loon/LuckinCoffee.js`。

> 早期版本把 `com.bjlc.luckycoffee` 误认成「幸运咖」，因此仓库里还留了一份旧文件名镜像 `Loon/LuckyCoffee.lpx` / `Loon/LuckyCoffee.js`（内容与新文件一致，指向同一个脚本）。旧订阅地址不会 404，但请尽量换到新地址。

### 一个前提：业务接口的响应体是加密的

抓包（135 条，`LuckyClient/5.3.97`，`x-lk-akv: 5.3.97`）看到的事实：

- `capi.lkcoffee.com` / `ecapi.lkcoffee.com` 的 `/resource/m/**` 响应体是 `base64url` 字符串，**不是 JSON**（2 KB～22 KB 不等）。
- 解密后字节长度**全部是 16 的倍数**；把 50 条密文拆成 3518 个 16 字节块，块 0 在 47/50 条里重复，同一个块还会出现在不同偏移上，两两 XOR 后大片为 0。
  → **AES-ECB**：同一明文永远得到同一密文，块可跨响应剪切复用，无链式、无随机 IV。
- 密钥由服务端随 `x-lk-akv` 版本下发，App 二进制不在手上（附件里的 96 MB IPA 是另一个 App），**Loon 里既解不开也加密不回去**。

所以插件不猜明文，而是「**整包替换**」：把抓包得到的同接口族的「空数据成功」密文原样回给 App。
这串密文是服务端自己下发的，App 用自己的密钥解出来就是一条 `code` 正常、`data` 为空的响应，于是轮播、广告位、推荐位自然消失——不需要知道算法，也不需要知道密钥。

佐证：`abtest/activeinfos`、`sys/visual/effect/modules`（两次）、`sys/base/getBackgroundConf` 四个语义完全不同的接口，返回的 320 字符密文**前 276 字符逐字节一致**，只有末尾约 44 字符不同（疑似时间戳/请求标识）。
说明前 13 个 16 字节块就是通用的「成功 + 空数据」信封，与具体业务无关。脚本里的 `LK_EMPTY` 取的就是这一串。

### 2026-12-22：修掉切 tab 闪退 + 照 fmz200 合集补上原生 Rewrite

上一版把三个**模块清单**端点（`sys/common/modules`、`sys/base/mySectionShow`、`sys/homePage/contactor/modules`）并进了默认就开的 `homeAds`，整包置空后 App 拿不到模块清单，**实测点底栏 tab 就闪退**。已全部撤回，改成一个**默认关闭**的 `modules` 开关（只为排查保留，别开）：

```ini
modules = switch,false,type=boolean,tag=模块清单强清（会闪退，勿开）,desc=…
```

同时照实测有效的合集 `fmz200/wool_scripts`（`Loon/plugin/blockAds.plugin` 第 6324–6330 行那 6 条）移植了**不经过 JS 的原生 `[Rewrite]` 层**（Loon 旧版语法，build 729+ 保证支持）：

```ini
[Rewrite]
^https?://capi\.lkcoffee\.com/resource/m/sys/app/adposNew response-body-replace-regex \{.+\} {"status":"SUCCESS"}
^https?://(ec|c)api\.lkcoffee\.com/resource/m/eorder/product/popAppTagProductList response-body-replace-regex \{.+\} {"status":"SUCCESS"}
^https?://m\.lkcoffee\.com/ecapi/resource/m/member/exchange/page response-body-replace-regex \{.+\} {"status":"SUCCESS"}
^https?://m\.lkcoffee\.com/capi/resource/m/growUp/main response-body-replace-regex "popTitle"\s*:\s*"[^"]*" "popTitle":""
^https?://img0[1-9]\.luckincoffeecdn\.com/group\d/M00/[A-Z0-9]{2}/[A-Z0-9]{2}/[a-zA-Z0-9]{29}\.(jpg|jpeg)_\.webp reject-200
```

- 前三/四条只在响应体是**明文 JSON** 时命中（密文里没有 `{}`，正则空转），与合集的 `response.body.replace(/\{.+\}/, "{\"status\":\"SUCCESS\"}")` 等价。故意用 `response-body-replace-regex` 而不用 `mock-response-body`：后者会把密文也无条件覆盖成明文。
- 第五条是广告图 `reject-200`（1×1 空图），所以 `[Mitm]` 同时补上了 `img0*.luckincoffeecdn.com`。
- 脚本侧照样双保险：所有业务规则都补了 `plain: "statusSuccess"`，明文 JSON 响应也会被脚本换成 `{"status":"SUCCESS"}`（之前脚本对“没声明 plain 的明文”一律放行，这层等于白瞎）。密文路径（密钥族硬门 + `LK_EMPTY` 整包替换）不变。
- 顺带把 `popAppTagProductList` 的正则从 `ecapi` 扩到 `(ec|c)api`（合集两边都命中）。
- 离线回归 `lk_selftest.js` 同步更新：`pass=318 fail=0`。

### 做了什么

**改写（`[Script]`，1 条 `http-response`，按 URL 匹配后走内置规则表）**

| 接口（`/resource/m/…`） | 开关 | 效果 |
|---|---|---|
| `sys/app/carousel` | `homeAds` | 首页轮播置空 |
| `sys/app/adposNew` | `homeAds` | 首页广告位置空 |
| `sys/visual/effect/modules` | `homeAds` | 首页视觉特效/装饰置空 |
| `sys/base/getBackgroundConf` | `homeAds` | 首页背景图置空 |
| `sys/location/pushshop` | `homeAds` | 推荐门店推送置空 |
| `promotion/giftCard/topPage` | `homeAds` | 礼品卡页顶部推荐置空 |
| `ecapi…/eorder/product/popAppTagProductList` | `popAds` | 弹窗商品推荐置空 |
| `aigc/showAIButton` | `homeExtra`（默认关）| 首页 AI 按钮置空 |
| `growUp/growUpEnter` | `homeExtra`（默认关）| 成长任务入口置空 |
| `sys/common/modules`、`sys/base/mySectionShow`、`sys/homePage/contactor/modules` | `modules`（**默认关，开了会闪退**）| 首页模块清单/我的页模块清单/首页联系人模块整包清空。2026-12-21 晚曾并入默认组，**实测点底栏 tab 就闪退**，2026-12-22 已拆回独立的默认关开关 |
| ~~`resource/ams/v2/version/client`~~ | **不处理（已移除）** | 广告管理系统版本接口。响应密文属**另一套密钥族**（前缀 `DLYsYZrcS_…`），塞 `LK_EMPTY` 会让 App 解密失败直接闪退，详见下面「为什么会闪退」 |
| ~~`promotion/myself/membercouponredspot`~~ | **不处理（已移除）** | 我的页优惠券红点接口。密文与 `LK_EMPTY` 只共前 21 字符（另一套信封），塞 `LK_EMPTY` 后切「我的」页闪退，详见下面「为什么会闪退」 |
| `sys/base/homeshop`、`sys/base/prevhomeshop`、`sys/base/location`、`sys/config/value`、`abtest/activeinfos` | `deep`（默认关）| 首页门店/定位/全局配置/AB 分组整包清空 |
| ~~`gatekeeper/batchmodulecontrol`、`sys/sysDict`~~ | **不处理（已移除）** | 底栏试验：两者密文与 `LK_EMPTY` 同族，但整包置空后 App 读不到模块开关/系统字典，**打开即闪退**，已彻底删除，详见下面「底栏的电商和会员卡能去掉吗」 |
| `mkt.lkcoffee.com/webdialog`（明文 HTML） | `popAds` | 弹窗页面直接换成空白 HTML（**不 REJECT**，避免 App 报网络错误） |
| `m.lkcoffee.com` 旧网关 `growUp/main`、`member/exchange/page` | `legacy` | 明文改写：清空成长中心弹窗 `popTitle`、兑换页换成 `{"status":"SUCCESS"}` |

**参考奶思 `AD.plugin`（`LeBron93/lewis` 的 `Plugins/AD.plugin`）做了什么**

那个文件第 2312–2318 行有一段 `# > 瑞幸咖啡`，用的正是 `lkcoffee.com` 主机。逐条评估后：

| 奶思那条 | 处理 | 原因 |
|---|---|---|
| `m.lkcoffee.com/capi/resource/m/growUp/main`（清 `popTitle`） | **已吸收** | 本插件新增 `legacy` 开关，脚本同时支持「明文按规则改写」 |
| `m.lkcoffee.com/ecapi/resource/m/member/exchange/page`（换 `{"status":"SUCCESS"}`） | **已吸收** | 同上 |
| `capi…/sys/app/adposNew` 的 `replace(/\{.+\}/…)` | **已采用（原生 `[Rewrite]`）** | 响应体是 base64url 密文时正则空转、无损；万一是明文 JSON 就直接替成 `{"status":"SUCCESS"}`（2026-12-22 补） |
| `ecapi…/popAppTagProductList` 的 `mock("json",…)` | **半采用（只取正则，不取 mock）** | `mock` 会把密文也无条件换成明文、App 解密失败；改成 `response-body-replace-regex \{.+\}`，只在明文时命中，密文仍走 `LK_EMPTY` 整包替换 |
| `img0*.luckincoffeecdn.com` 的图片 `reject(200)` | **已采用（pattern 原样）** | 2026-12-22 按用户反馈补上；注意现行抓包 CDN 路径（`luckymediaadmin/2026/12/05/…jpg_.webp`、`group2/M00/7F/CC/….png`）与合集这条正则（`group\d/M00/XXXX/XXXX/29位.webp`）并不完全对得上，所以它目前更多是兵不血刃的保险；真被命中时只会把广告图换成 1×1 空图 |

顺带说明：现行抓包里**没有出现过 `m.lkcoffee.com`**（135 条请求全部走 `capi` / `ecapi` / `mkt` / `img0*` / `sentry`），旧网关两条属新版已不走的遗留路径，所以 `legacy` 即使关掉也不影响精简效果。

**阻断（`[Rule]`，3 条 DOMAIN + 3 条 URL-REGEX）**：只有纯上报，不碰业务。

- `sentry.lkcoffee.com` —— Sentry 崩溃日志
- `ipv6.shuzilm.cn` —— 数盟设备指纹上报
- `dualstack-logs.amap.com`、`dualstack-restios.amap.com/sdk/compliance/params` —— 高德 SDK 日志
- `gw.alipayobjects.com/config/loggw/logConfig.do`、`iuni.telecome.cn/i/(idaa|idcc|mdna)/` —— 支付宝/运营商日志网关

**故意不拦**：`dispatcher.is.autonavi.com`（定位）、`mobilegw.alipay.com/mgw.htm`（支付）、`iuni.telecome.cn/i/iudd/valid`（推送/号码注册）——拦了会影响正常功能。

### 实现细节

- 改写密文时同时删掉 `content-length` / `content-encoding` / `etag` / `luckin-etag` / `content-md5` / `x-lk-sign`，否则 App 会按旧长度/gzip 解错。
- 只有「长得像密文」的响应体才替换（先剔掉空白，再要求 `^[A-Za-z0-9+/_-]+={0,2}$` 且 ≥ 64 字符）：明文 JSON、空体、502 错误页一律放行，不会误伤。
- 幂等：响应体已经是 `LK_EMPTY` 时直接 `$done({})` 不再包裹。
- **密钥族硬门**：替换前先比对「去空白后的前 40 字符」是否与 `LK_EMPTY` 的前 40 字符逐字节相同（同族实测最短共 42 字符，异族最多 21 字符），不同族就原样放行并打日志。这道门不接管任何开关，无条件生效。
- `[Script]` 只保留一条 `http-response`，正则是 `^https?://[a-z0-9.-]*lkcoffee.com/`（把整台 lkcoffee 主机的响应都过一遍脚本，未命中的走「未匹配规则」直接放行并记轨迹），目的是把没覆盖到的接口扒出来。`homeshop` / `config/value` / `abtest/activeinfos` 归 `deep` 管，默认关。
- 运行时轨迹：脚本往 `$persistentStore` 的 `lk_trace_v1` 记最近 60 条 `[时间, 主机+路径, body 长度, 前缀 16, 动作]`，动作码 `empty:xxx`（已清空）/ `off:xxx`（被开关放行）/ `norule`（没命中任何规则）/ `famdiff:xxx`（密钥族不同被硬门放行）/ `plain:` / `notenc:`。用 Loon 的 MCP `script_run` 读 `$persistentStore.read("lk_trace_v1")` 就能看出来哪个接口漏了。
- 日志前缀 `Luckin` + 接口短路径（如 `Luckin 首页轮播 -> 整包替换为空响应 /resource/m/sys/app/carousel（原 364 字符）`），Loon → 日志里可以直接看出哪条命中、哪条被开关放行。

### 开关（`[Argument]`）

```ini
[Argument]
homeAds    = switch,true,type=boolean,tag=首页广告与装饰,desc=
popAds     = switch,true,type=boolean,tag=弹窗广告,desc=
legacy     = switch,true,type=boolean,tag=旧版网关兼容,desc=
homeExtra  = switch,false,type=boolean,tag=首页额外入口（高风险）,desc=
deep       = switch,false,type=boolean,tag=深度精简（首页门店与全局配置，高风险）,desc=
modules    = switch,false,type=boolean,tag=模块清单强清（会闪退，勿开）,desc=
```

（共 6 个开关；实际文件里每行都带完整的中文 `desc=` 说明，这里为了对齐省略）

`homeExtra` / `deep` 默认关（详细原因见下面「已知局限」第 6 条）。原来的 `aggressive` 开关已改名为 `modules`，并保持**默认关**（2026-12-22：它管的是三个模块清单端点，并入默认开后实测点底栏 tab 就闪退，已紧急拆回）。

### 已知局限（必读）

1. **App 升级换密钥后旧密文可能失效**。`LK_EMPTY` 是与 `x-lk-akv` 版本绑定的抓包产物；升级后若广告回来、或首页整块空白，重新抓一条同族「空成功」响应把脚本里的 `LK_EMPTY` 换掉即可（320 字符）。
2. 因为是整包替换，接口里**非广告字段也会一并清空**（只对上面列出的展示位接口这么做，不影响下单/支付/门店/优惠券本身）。
3. 首次使用需信任证书并开启 MITM；`[Mitm] hostname` 只有 `capi.lkcoffee.com`, `ecapi.lkcoffee.com`, `mkt.lkcoffee.com`, `m.lkcoffee.com`, `img0*.luckincoffeecdn.com` 五个（`m.lkcoffee.com` 只为 `legacy` 旧网关留的，新版已不走；`img0*` 是 2026-12-22 为广告图 `reject-200` 补的）。
4. 离线回归：`lk_selftest.js`（用抓包数据 + 旧网关合成样例 + 异族样本跑 318 条断言，0 失败）。
5. **已经踩过四次闪退坑**（`ams/v2/version/client` 导致打开即崩、`membercouponredspot` 导致切 tab 闪退、底栏试验的 `sysDict` / `batchmodulecontrol` 导致打开即崩），前三个端点已从规则里删掉并新增了无条件的「密钥族硬门」；第四个（2026-12-22）是三个模块清单端点整包置空导致切 tab 闪退，已挪进默认关的 `modules` 开关——详见下面「为什么会闪退」。
6. `homeExtra` / `deep` 默认关：这几类接口除了广告还挂着真实功能模块，整包清空有可能出现空白区块或掉功能。想要更激进就在插件参数里打开，出现异常见得关回去。（`aggressive` 已改名为默认关的 `modules`，三个模块清单端点默认放行——开了会切 tab 闪退。）
7. **底栏的「电商」「会员卡」两个 tab 去不掉**：抓包里的 135 条请求没有任何控制底栏的接口；把最像的两个入口开关接口（`sys/sysDict`、`gatekeeper/batchmodulecontrol`）整包置空后 App 打开即闪退，所以已经彻底删掉这两个端点的处理（连开关都不再提供）。底栏是 App 原生写死的，Loon 只能在网络层动手、改不了界面。
8. 与本仓库以外的手写瑞幸规则（例如奶思 `AD.plugin` 的瑞幸段）**不要同时开**：同一 URL 命中两条响应脚本时只有一个生效，`mock("json",…)` 写了明文反而会让 App 出问题。用本插件时把奶思那边的瑞幸段关掉即可。

### 为什么装上后广告先没了、等一会儿又回来了？

这是瑞幸页面自己的加载顺序造成的，不是插件没生效：

1. 启动阶段先回的是小接口（`carousel` / `adposNew` / `effect/modules` 等，一条几百字节～几 KB），插件把它们替成空数据，所以打开瞬间看着干净。
2. 随后才陆续回来一批**大体积模块清单**：`sys/common/modules`（单次 25 KB，抓包里一共回了 6 次）、`sys/base/mySectionShow`（14 KB）、`sys/config/value`（8.6 KB）、`sys/sysDict`（4.4 KB）、`gatekeeper/batchmodulecontrol`（3.2 KB）。
3. App 拿到这些模块清单后才把「活动/推荐/营销卡片」渲染出来 —— 这些内容之前被当成普通功能模块没动，所以看起来就是「等一会儿广告又回来了」。
4. 抓包里 135 条请求**没有任何第三方广告 SDK 域名**，广告素材全部来自 `img0x.luckincoffeecdn.com` 的 CDN 图片，图片只是在渲染模块清单时被拉取。**但 2026-12-22 实测：把模块清单整包清掉（`modules`）会直接闪退**，所以现在的做法改成对可安全下手的明文响应体/广告图片动手（原生 `[Rewrite]` + 广告图 `reject-200`）。

所以本版新增了 `deep` 开关（**默认关**）：清首页门店（`homeshop` / `prevhomeshop`）、定位（`sys/base/location`）、全局配置（`sys/config/value`）、AB 分组（`abtest/activeinfos`）。这些接口也参与广告/模块下发，但同时挂着点单功能，默认不敢开。（字典 `sysDict` 与模块开关 `batchmodulecontrol` 曾试着单独搞一个开关，结果置空后打开即闪退，已彻底删除。）

2026-12-22 补充：`sys/common/modules`（25KB）、`sys/base/mySectionShow`（14KB）、`sys/homePage/contactor/modules` 这三个**模块清单**端点确实能掉广告，但整包置空后**点底栏 tab 就闪退**，所以它们现在归默认关的 `modules` 开关（只为排查保留）。想挡「过一会儿广告又回来」目前靠原生 `[Rewrite]` 把明文响应换成 `{"status":"SUCCESS"}` 和广告图 `reject-200`。

如果还有残留：那三个**模块清单**端点已经被 `modules` 挡在门外（默认开），所以剩下的嫌疑只有两类——要么是没覆盖到的接口，要么是被 `deep` 拦在门外的几个接口（`homeshop` / `config/value` / `abtest/activeinfos`，默认关）。

排查方法：打开瑞幸复现一次，然后用 Loon 的 MCP `script_run` 读 `$persistentStore.read("lk_trace_v1")`，每条记录长这样：

```
[1766300000000,"capi.lkcoffee.com/resource/m/sys/common/modules",25260,"sjGdP6Ka-rarKkNi","empty:通用模块"]
```

动作码含义：`empty:` 已清空、`off:` 被开关放行、`norule` 没命中任何规则（就是漏掉的接口）、`famdiff:` 密文族不同被硬门放行、`plain:`/`notenc:` 是明文或不是密文。看到 `norule` 或 `famdiff:` 的路径，就是下一个要补的接口。

也可以自查：复现后看 Loon → 日志，搜 `Luckin`。能看到两类行：`Luckin xxx -> 整包替换为空响应 /resource/m/…`（已拦）和 `Luckin xxx 开关 xxx 关闭，放行 /resource/m/…`（被开关放行，就是它）。把放行的接口名发我，就能把它归到一个新开关里。

### 底栏的电商和会员卡能去掉吗？

结论：**试过了，不行 —— 而且会闪退，相关代码已全部删除。**

1. 把 135 条抓包请求按路径过了一遍，**没有任何名字带 tab / bottom / mall / vip / navigation 的接口**（瑞幸域名下只有 48 条请求，全部是 `sys/…`、`promotion/…`、`eorder/…`、`aigc/…`、`growUp/…` 这些），也就是说「底栏显示哪几个 tab」没有一个专门的配置接口被抓到。
2. 瑞幸的业务响应体**全是密文**，解密不了，所以也无法确认某个接口里到底有没有 `tabList` 这样的字段。
3. 按命名最可能是「功能入口开关」的只有两个：`gatekeeper/batchmodulecontrol`（模块开关）和 `sys/sysDict`（系统字典）。它们与 `LK_EMPTY` 同族（密文前缀一致），所以当时以为置空不会出密钥族问题，就试了一下。
4. **实测结果：置空后 App 打开即闪退。** 这两个接口不是广告位，它们下面挂着全 App 要用的功能开关 / 字典，一清空 App 启动时拿不到就能崩。（2026-12-21 已把这两个端点从规则里**彻底删除**，`tabBar` 开关也一并拿掉，不再提供。）
5. 所以底栏这两个 tab 基本可以确认是 App 原生写死的（或者靠本地缓存 / 其他协议下发），**Loon 只能在网络层动手，改不了界面**。如果以后真想接着折腾，需要先抓一份从**冷启动到首页加载完**的完整 HAR，再从里面找有没有漏掉的入口接口（就算找到，也不能再随手置空）。

### 为什么会闪退？（重要）

一句话：**不要给「不同密钥族」的接口喂 `LK_EMPTY`。**

- `LK_EMPTY` 来自 `abtest/activeinfos` 那一族，密文固定以 `sjGdP6Ka-rarKkNiKWMi4WFdoWKe81zVGGMmJ8s1` 开头。同一族（几十个接口）互相换着用都没事，App 能正常解出「空数据成功」。
- 但 `resource/ams/v2/version/client`（广告 SDK 的版本/开关下发）的响应是 `DLYsYZrcS_Kr93Ej3VaeZGNGFanm36xKmuEdbh_vf1nggmXaV0EXamR7v446…` 开头，**前缀完全不同、长度 640 字符** —— 是另一套密钥加密的。塞进 `LK_EMPTY`，App 用自己那把钥匙解出一堆垃圾，JSON 解析直接就崩了；而该接口在启动时就会被请求，表现就是「一打开就闪退」。
- 因此这一条**已从插件和脚本里彻底删除**，也不会再作为开关提供。

**第 2 次：一点其它 tab 就闪退 —— `promotion/myself/membercouponredspot`**

- 把 135 条抓包密文逐字符和 `LK_EMPTY` 对比，共同前缀长度分布：42~320 字符（同族，43 条）/ 21 字符（3 条）/ 0 字符（异族，62 条）。→ **同族最短共同前缀 42 字符**；异族要么 0 字符（ams 那类），要么只有 21 字符。
- `membercouponredspot`（我的页优惠券红点，364 字符）正好是「只共 21 字符」那一类：首 16 字节块与 `LK_EMPTY` 相同，但信封结构不同，从第 22 字符起就分岔。塞 `LK_EMPTY` 后 App 解出的字段对不上（缺字段），而它只在我的页 / 切 tab 时才被请求 → 表现就是「启动正常、一点其它 tab 就闪退」。
- 所以这条规则和 `mineAds` 开关**一并删除**。（之前「实测只掉红点不崩」的结论是错的，已撤回。）

**第 3 次：底栏试验导致打开即闪退 —— `sys/sysDict` / `gatekeeper/batchmodulecontrol`**

- 这两个接口的密文与 `LK_EMPTY` 同族（共同前缀 42 / 43 字符），所以密钥族硬门拦不住它们（它们本来就是合法同族）。
- 但它们是「系统字典」和「模块开关」，含非广告的全局配置；整包置空后 App 启动时拿不到这些开关/字典就会崩，表现就是打开即闪退。
- 因此这两个端点已从规则里彻底删除，对应的 `tabBar` 开关也不再提供（之前开过这个开关的，更新插件后参数会自动消失）。

**第 4 次（2026-12-22）：点底栏 tab 就闪退 —— 三个模块清单端点**

- `sys/common/modules`（25KB）、`sys/base/mySectionShow`（14KB）、`sys/homePage/contactor/modules` 与 `LK_EMPTY` 同族，硬门拦不住；整包置空后 App 拿不到页面模块清单，**切 tab 时就崩**。
- 已把这三个端点从 `homeAds` 里抽出来，放进单独的 `modules` 开关并**默认关**。除非你在排查，否则不要开。

**现在的保护：密钥族硬门（无条件生效）**

- 脚本在替换前先把原 body 去空白，看**前 40 个字符是否与 `LK_EMPTY` 的前 40 字符逐字节相同**（同族实测最短 42、异族最多 21，40 留了余量）；不同就 `$done({})` 原样放行，日志里会写 `Luckin … 密文族不同，已放行 /resource/m/…（原 N 字符，前缀 xxx）`。
- 这道门不看任何开关，也就是说以后即使又误加了不认识的接口，只要不是同族也只会被放行，不会再崩。

> 如果你装的还是旧版（带 `amsAd` / `mineAds`）：在 Loon → 插件 → 瑞幸咖啡 App 净化 → 参数里把这两个开关关掉，或直接更新新版（新版已不再有这两个开关）。若还崩，把 Loon → 日志里搜 `Luckin` 的几行发我，特别是带 `密文族不同，已放行` 的。

### 使用

```ini
[Plugin]
https://raw.githubusercontent.com/LeBron93/loon-rules/main/Loon/LuckinCoffee.lpx, enabled=true
```

脚本地址（插件里已写死，无需手动添加）：
`https://raw.githubusercontent.com/LeBron93/loon-rules/main/Loon/LuckinCoffee.js`


---

## Loon/Zhihu.lpx

知乎 App 去广告。目标很具体：**自己搜话题 → 点开回答/文章 → 内容下方推荐流里的广告**。

### 广告在哪

抓包 704 条 HTTP 记录、逐条排查后，结论出奇地干净：

| 位置 | 有没有广告 |
|---|---|
| 内容页 HTML `/appview/p/<id>` | **没有**。`ad_info` / `adjson` / `advert` / `is_ad` / `ad_zone` 计数全为 0，只有一处 `sugar.zhihu.com/plutus_adreaper/content_monitor_log` 曝光埋点 URL |
| 搜索接口 `/api/v4/search_v3` | 没有 |
| 推荐接口 `data` 数组 | **干净**。10 条推荐阅读里出现的 `is_ad` / `advert` 只是 author 上的 `is_advertiser: false` |
| **推荐接口 `ad_info.adjson`** | **广告全在这**。`www.zhihu.com/api/v4/articles/<id>/recommendation` 响应顶层是 `['paging','data','recommend_info','ad_info']`，`ad_info` 只有一个键 `adjson`（字符串化 JSON），解开是 `{"ads":[…]}` |

实测 `ads` 里有 3 个元素：1 条真广告 + 2 条 `id:0 / creatives:null` 的占位。真广告是 `ad_zone_id 1620`、`template: big_image_plutus / video_plutus`（品牌「懂车帝」「灵画师」），埋点全部指向 `sugar.zhihu.com/plutus_adreaper`。
所以广告是 **App 原生消费 recommendation JSON 的 `ad_info` 渲染出来的**，改 HTML 没有意义。

### 插件做了什么

1. `ad_info.adjson` → 把里面 `ads` 清空成 `[]` 再回串，**保留 `ad_info` 外壳**（不删键，避免 App 空指针）；`data` 数组逐字节不动。
2. `api.zhihu.com/next` 每条 item 的 `ad_info` 按 App 原生空占位形态清理，并剔除带 `ad_zone_id` / `za_ad_info` 的条目。
3. `commercial_api`（开屏 `launch_v2` / 顶部 banner / 浮层 / 二楼 / 下拉刷新 / `sdk/prefetch`）与 `ad-style-service` 直接返回抓包里实测的「无广告空响应形态」，作为兜底：
   - `launch_v2`、`real_time_launch_v2` → `{"launch":"{\"ads\":[]}","search_eggs":"{\"ads\":[]}"}`
   - `banners_v3/app_topstory_banner` → `{"banner":"{\"ads\":[]}"}`
   - `sdk/prefetch` → `{"timer":600,"sdk":[]}`
   - 其余 → `{}`
4. `[Rule]` 整域 REJECT `sugar.zhihu.com`（广告埋点与回调整域）。

搜索接口、内容正文本体、`content-promotion/super-coupon/remind`（`{"data":{"show":false}}`）、`creator/people/*/promotion`、`search/clicked_recommendation` 这些带 promotion 字样但无害的接口**都不碰**。

### 参数

| 参数 | 默认 | 作用 |
|---|---|---|
| `contentAd` | 开 | 清 `/api/v4/*/recommendation` 的 `ad_info.adjson` |
| `nextAd` | 开 | 清 `api.zhihu.com/next` 的 `ad_info` |
| `commercial` | 开 | 商业化投放接口返回空响应 |
| `debug` | 关 | 清理成功时弹一条系统通知（4 秒节流），用来确认真机命中 |

### 没做的

- **首页信息流广告**：`api.zhihu.com/topstory/recommend` 里是 6 个 `ComponentCard`（SDUI），广告藏在 `dataV1` 里的 `brief: "{\"type\":\"feed_advert\"}"` / `za_ad_info_json` / `glory_adreaper`，结构嵌套深、改坏风险高，本轮没做。
- **回答页**：本次抓包里完全没有 `/answers/` 请求（点开的都是专栏文章 `/appview/p/<id>`），所以规则同时写了 `articles` 与 `answers` 两种路径，但答案页是否还有别的广告接口未验证。若真机在答案页仍见广告，请重新抓包（`loon_capture_start`）。

### 使用

```ini
[Plugin]
https://raw.githubusercontent.com/LeBron93/loon-rules/main/Loon/Zhihu.lpx, enabled=true
```

脚本地址：`https://raw.githubusercontent.com/LeBron93/loon-rules/main/Loon/Zhihu.js`
