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
