// 瑞幸咖啡（Luckin Coffee / com.bjlc.luckycoffee）App 净化 · Loon 版
//
// 背景：capi.lkcoffee.com / ecapi.lkcoffee.com 的业务响应体是 App 层加密后的 base64url 串
// （实测为 AES-ECB 块结构：同一明文永远得到同一密文，块在响应间可自由复用，密钥随版本下发）。
// 在 Loon 里既解不开也加密不回去，所以这里的做法是「整包替换」：
// 直接把抓包得到的同接口族「空数据成功响应」密文原样返回。
// 这套密文是服务端自己下的，App 用它自带的密钥解出来就是一条 code 正常的空响应，
// 于是轮播、广告位、推荐位、红点自然消失；不需要知道算法，也不需要知道密钥。
// 前提：App 版本（x-lk-akv）不升级换密钥。升级后若接口恢复打广告，重新抓包替换 LK_EMPTY 即可。
//
// 明文页 mkt.lkcoffee.com/webdialog（开屏/首页弹窗广告）没有加密，直接改写成空白页。
//
// 【红线】不要往「不同密钥族」的接口里塞 LK_EMPTY：
// 同一把密钥下，同一套「响应信封」的不同接口，密文前 40 字符逐字节一致
// （实测 carousel / adposNew / effect/modules / getBackgroundConf / pushshop / giftCard /
//   popAppTagProductList / common/modules / homeshop ... 全都是这样）。
// 前缀不一致就说明：要么换了密钥，要么这个接口的信封结构根本不是这一套，
// 塞进去 App 解不开或者解出畸形数据 → 直接闪退。
// 所以脚本里加了一道「密钥族硬门」：前缀（前 40 字符）与 LK_EMPTY 不一致的一律原样放行，绝不替换。
//
// 已按这条红线移除的端点（不要再加回来，除非能抓到它们自己族的空响应密文）：
//   resource/ams/v2/version/client        前缀 DLYsYZrcS_… 另一套密钥 → 打开即闪退
//   promotion/myself/membercouponredspot  与 LK_EMPTY 只共前 21 字符，是另一套信封 → 切「我的」页闪退
//
// 另兼容旧版网关 m.lkcoffee.com 上两条早年规则（来自 AD.plugin「瑞幸咖啡」段）：
//   capi/resource/m/growUp/main          明文里把 popTitle 清空
//   ecapi/resource/m/member/exchange/page 明文里换成 {"status":"SUCCESS"}
// 这两条在 5.3.97 的抓包里一次都没出现（新版已走 capi.lkcoffee.com），
// 有明文和密文两条分支：明文按上面处理，密文照旧整包替换；用 legacy 开关可整体关掉。

// 抓包自 abtest/activeinfos 的「空数据成功」响应密文：320 字符 = 240 字节 = 15 个 16 字节块。
// 佐证：sys/visual/effect/modules(2 次)、sys/base/getBackgroundConf 这三个语义完全不同的接口
// 返回的密文与此串前 276 字符逐字节一致，只有末尾约 44 字符不同（疑似时间戳/请求标识字段），
// 说明前 13 个块就是通用的「code 正常 + data 为空」信封，与具体业务数据无关。
const LK_EMPTY = "sjGdP6Ka-rarKkNiKWMi4WFdoWKe81zVGGMmJ8s1-LMK7OBSZdMeCFGCkfC1wy_amLUTJ0bubYgt8m_qOlNU88OeBDqO-bxiiV1-WxNkSGq-0xAamO3NTMA_hk2TFwsgAQuWChEGUVkIWtNJLnsTjVehPCuEUol3i3QVLRHz020VF-V-EWvDJWq1vLVJ1imKbnVp3qSvdtXfeJluoyZpVTNj6u0UiZaN3oBp4Af1xrm_qI3AEpej98PQnKI_gH_ZQCgjO_vyFRvBcZF-l6XnviWd-rNlSzEAob6b5E61SfZ85JFF1T1_KknAezxzb9OH";

// 密钥族指纹：同一族的响应密文这 40 个字符逐字节相同（实测同族样本最短共同前缀 42 字符，
// 异族样本要么 0 字符要么只有 21 字符）。低于 40 就判定不同族，直接放行。
const LK_FAMILY = LK_EMPTY.slice(0, 40);

const LK_EMPTY_HTML =
  '<!doctype html><html><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width,initial-scale=1">' +
  "<style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}</style>" +
  "</head><body></body></html>";

// 开关名 -> { on: 默认值, desc }
const LK_GROUPS = {
  homeAds: { on: true, desc: "首页轮播/广告位/视觉特效/背景图/推荐门店/礼品卡推荐" },
  popAds: { on: true, desc: "弹窗广告与弹窗商品推荐" },
  legacy: { on: true, desc: "旧版 m.lkcoffee.com 网关（成长中心弹窗标题/兑换页）" },
  homeExtra: { on: false, desc: "AI 按钮与成长任务入口（默认保留）" },
  aggressive: { on: false, desc: "整包替换通用模块/我的页模块（可能白屏）" },
  deep: { on: false, desc: "首页门店/全局配置/字典/模块开关（可能影响点单）" },
  // 试验性开关：底栏的「电商」「会员卡」两个 tab 我们没有直接抓到控制它的接口，
  // 抓包里最像「功能入口开关」的是 gatekeeper/batchmodulecontrol（模块开关）和
  // sys/sysDict（系统字典），两者本来挂在 deep 里。拆出来单独一个开关，方便用户
  // 单独验证底栏能不能被服务端配置去掉，而不必连首页门店/定位一起清空。
  tabBar: { on: false, desc: "底栏精简试验：模块开关与系统字典整包置空（可能影响点单）" }
};

// 接口 -> 所属开关。只有命中的接口才会被处理，其它一律原样放行。
// plain 字段：响应是明文 JSON 时怎么改（"popTitle"=清空弹窗标题，"statusSuccess"=整包换成成功）；
//            没有 plain 的规则遇到明文一律放行。
const LK_RULES = [
  { key: "homeAds", name: "首页轮播", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/app\/carousel/i },
  { key: "homeAds", name: "首页广告位", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/app\/adposNew/i },
  { key: "homeAds", name: "首页视觉特效", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/visual\/effect\/modules/i },
  { key: "homeAds", name: "首页背景图", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/base\/getBackgroundConf/i },
  { key: "homeAds", name: "推荐门店推送", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/location\/pushshop/i },
  { key: "homeAds", name: "礼品卡顶部推荐", re: /capi\.lkcoffee\.com\/resource\/m\/promotion\/giftCard\/topPage/i },
  { key: "popAds", name: "弹窗商品推荐", re: /ecapi\.lkcoffee\.com\/resource\/m\/eorder\/product\/popAppTagProductList/i },
  // 已移除：promotion/myself/membercouponredspot（我的页优惠券红点）。
  // 它的密文与 LK_EMPTY 只共前 21 字符，是另一套信封，替换后 App 解出畸形数据 → 切 tab 闪退。
  { key: "legacy", name: "旧网关成长中心弹窗", re: /m\.lkcoffee\.com\/capi\/resource\/m\/growUp\/main/i, plain: "popTitle" },
  { key: "legacy", name: "旧网关兑换页", re: /m\.lkcoffee\.com\/ecapi\/resource\/m\/member\/exchange\/page/i, plain: "statusSuccess" },
  { key: "homeExtra", name: "AI 按钮", re: /capi\.lkcoffee\.com\/resource\/m\/aigc\/showAIButton/i },
  { key: "homeExtra", name: "成长任务入口", re: /capi\.lkcoffee\.com\/resource\/m\/growUp\/growUpEnter/i },
  { key: "aggressive", name: "通用模块", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/common\/modules/i },
  { key: "aggressive", name: "我的页模块", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/base\/mySectionShow/i },
  { key: "aggressive", name: "首页联系人模块", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/homePage\/contactor\/modules/i },
  { key: "deep", name: "首页门店", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/base\/homeshop/i },
  { key: "deep", name: "上次首页门店", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/base\/prevhomeshop/i },
  { key: "deep", name: "定位信息", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/base\/location/i },
  { key: "deep", name: "全局配置", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/config\/value/i },
  // 系统字典 / 模块开关：原来挂在 deep 下，现独立成 tabBar 开关（底栏「电商」「会员卡」试验）。
  // 两者密文族前缀均与 LK_EMPTY 一致（实测 42 / 43 字符），替换不会因密钥族不同而闪退；
  // 但内容被清空后 App 读到的功能开关变少，可能影响点单入口，所以默认关闭。
  { key: "tabBar", name: "系统字典", re: /capi\.lkcoffee\.com\/resource\/m\/sys\/sysDict/i },
  { key: "tabBar", name: "模块开关", re: /capi\.lkcoffee\.com\/resource\/m\/gatekeeper\/batchmodulecontrol/i },
  { key: "deep", name: "AB 分组", re: /capi\.lkcoffee\.com\/resource\/m\/abtest\/activeinfos/i }
];

const LK_STATUS_SUCCESS = '{"status":"SUCCESS"}';

function lkLog(s) {
  try {
    console.log("Luckin " + s);
  } catch (e) {}
}

// 日志里只打 host+path，去掉又长又抖的 query，方便在 Loon 日志里 grep。
function lkShort(url) {
  try {
    return String(url).replace(/^https?:\/\//i, "").split("?")[0].slice(0, 96);
  } catch (e) {
    return "";
  }
}

function lkIsObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

// 读取 Loon 插件参数（[Argument] 里的开关）。
// 容错：$argument 可能是 undefined / 字符串 / 对象 / JSON 字符串；任何不确定形态按默认值。
function lkArg(key) {
  const def = LK_GROUPS[key] ? LK_GROUPS[key].on : false;
  let a;
  try {
    a = typeof $argument === "undefined" ? null : $argument;
  } catch (e) {
    return def;
  }
  if (a === null || a === undefined) return def;
  if (typeof a === "string") {
    const s = a.trim();
    if (!s) return def;
    if (s.charAt(0) === "{") {
      try {
        a = JSON.parse(s);
      } catch (e) {
        return def;
      }
    } else if (s === "true" || s === "false") {
      return s === "true";
    } else {
      const m = s.match(new RegExp(key + "\\s*[=:]\\s*([^,;\\s]+)", "i"));
      if (!m) return def;
      return /^(true|1|on|yes)$/i.test(m[1]);
    }
  }
  if (!lkIsObj(a)) return def;
  const v = a[key];
  if (v === undefined || v === null) return def;
  if (v === true || v === 1) return true;
  if (v === false || v === 0) return false;
  return /^(true|1|on|yes)$/i.test(String(v).trim());
}

// 只认「长得像密文」的响应体，明文 JSON / 空体 / 报错页一律不碰，避免误伤。
// 容错：先剥掉所有空白（密文可能被折行），并允许 base64 标准字符 + / 与 = 补位。
function lkLooksEncrypted(body) {
  if (typeof body !== "string") return false;
  const s = body.replace(/\s+/g, "");
  if (s.length < 64) return false;
  return /^[A-Za-z0-9+/_-]+={0,2}$/.test(s);
}

// 明文 JSON 的改写（只在规则声明了 plain 时才有意义）；返回 null 表示不改。
function lkPlainFix(body, mode) {
  if (typeof body !== "string") return null;
  const s = body.trim();
  if (s.charAt(0) !== "{" && s.charAt(0) !== "[") return null;
  if (mode === "statusSuccess") return LK_STATUS_SUCCESS;
  if (mode === "popTitle") {
    const re = /("popTitle"\s*:\s*")[^"]*(")/;
    if (!re.test(s)) return null;
    return s.replace(re, "$1$2");
  }
  return null;
}

// 改写响应体后要把跟旧 body 绑定的头一起删掉，否则 App 可能按旧 content-length / gzip 解错。
function lkCleanHeaders(h) {
  const out = {};
  const drop = /^(content-length|content-encoding|etag|luckin-etag|content-md5|x-lk-sign)$/i;
  if (lkIsObj(h)) {
    Object.keys(h).forEach(function (k) {
      if (!drop.test(k)) out[k] = h[k];
    });
  }
  return out;
}

(function () {
  const url =
    (typeof $request !== "undefined" && $request && $request.url) ||
    (typeof $response !== "undefined" && $response && $response.url) ||
    "";
  const body =
    typeof $response !== "undefined" && $response && typeof $response.body === "string"
      ? $response.body
      : "";
  const headers =
    typeof $response !== "undefined" && $response && $response.headers ? $response.headers : null;

  // 1) 明文弹窗页：直接换成空白 HTML
  if (/mkt\.lkcoffee\.com\/webdialog/i.test(url)) {
    if (!lkArg("popAds")) {
      lkLog("弹窗广告 开关关闭，放行");
      $done({});
      return;
    }
    lkLog("弹窗广告 -> 空白页 " + url.slice(0, 80));
    $done({ body: LK_EMPTY_HTML, headers: lkCleanHeaders(headers) });
    return;
  }

  // 2) 业务接口：密文整包替换，明文按规则声明处理
  let rule = null;
  for (let i = 0; i < LK_RULES.length; i++) {
    if (LK_RULES[i].re.test(url)) {
      rule = LK_RULES[i];
      break;
    }
  }
  if (!rule) {
    lkLog("未匹配规则，放行 " + lkShort(url));
    $done({});
    return;
  }
  if (!lkArg(rule.key)) {
    lkLog(rule.name + " 开关 " + rule.key + " 关闭，放行 " + lkShort(url));
    $done({});
    return;
  }

  const encrypted = lkLooksEncrypted(body);

  // 2a) 明文响应：只有规则声明了 plain 策略才改写（没声明说明这接口本来就不是明文，别乱动）
  if (!encrypted) {
    const fixed = rule.plain ? lkPlainFix(body, rule.plain) : null;
    if (fixed !== null && fixed !== body) {
      lkLog(rule.name + " -> 明文改写 " + lkShort(url) + "（原 " + body.trim().length + " 字符）");
      try {
        $done({ body: fixed, headers: lkCleanHeaders(headers) });
      } catch (e) {
        lkLog(rule.name + " 改写异常: " + e);
        $done({});
      }
      return;
    }
    lkLog(rule.name + " 响应体不像密文 " + lkShort(url) + "（len=" + (body ? body.length : 0) + "），放行");
    $done({});
    return;
  }

  // 密文响应：整包替换成空数据成功密文
  // 密钥族硬门：只有与 LK_EMPTY 同一密钥族的密文才允许替换（前缀逐字节一致）。
  // 前缀不同 = 另一套密钥或另一套信封 → App 解不开/解出畸形数据会闪退，一律原样放行。
  const packed = body.replace(/\s+/g, "");
  if (packed === LK_EMPTY) {
    lkLog(rule.name + " 已是空响应，无需改写 " + lkShort(url));
    $done({});
    return;
  }
  if (packed.slice(0, 40) !== LK_FAMILY) {
    lkLog(
      rule.name +
        " 密文族不同，已放行 " +
        lkShort(url) +
        "（原 " +
        packed.length +
        " 字符，前缀 " +
        packed.slice(0, 16) +
        "）"
    );
    $done({});
    return;
  }
  lkLog(
    rule.name +
      " -> 整包替换为空响应 " +
      lkShort(url) +
      "（原 " +
      body.trim().length +
      " 字符）"
  );
  try {
    $done({ body: LK_EMPTY, headers: lkCleanHeaders(headers) });
  } catch (e) {
    lkLog(rule.name + " 改写异常: " + e);
    $done({});
  }
})();
