// 美团 App 净化 · Loon 版
// 移植自 Quantumult X：ZenmoFeiShi/Qx 的 MT.snippet + MT.js
// 差异：在 QX 原逻辑上额外做了几处“界面精简”：待收货/待使用等信息流 scene、我的页的「我的服务」区块、
// 首页顶部促销横幅（newSimplifiedPromotionArea 等）、入口规则横幅、订单页顶部免单横幅、饿了么/购物车横幅等。
// 首页「猜你喜欢」信息流：feedguess.meituan.com/group/v2/recommend/homepage/city/<id>（不在 /lycoris/scene/ 下）。
// 首页下半部分的外卖信息流：wmapi-mt.meituan.com/mtapi/v6/home/feeds/tabs（外卖商家卡片流）与 .../feeds/rcmdboard（横排双窗推荐位）。
// 钱包默认原样保留；只有插件参数 walletOptimize 打开时，才清空「我的钱包」里的金融入口 bizEntrances。
// 逻辑与 QX 原脚本一致，只额外加了 console.log（前缀 MTQX）便于在 Loon 日志里核对是否命中。

const mtqxUrl = (typeof $request !== "undefined" && $request && $request.url) || "";
const mtqxHideTabs = ["video", "xiaotuan"];
const mtqxKeepTabs = ["homepage", "mine"];
const mtqxFeedScenes = ["gwc_feed1_2265", "personalcenter_2154", "dsh_feed_2506"];
// 兜底：scene 名里带 feed 的（dsh_feed_2506 之外的待收货/待使用、我的页等信息流分页场景）一并清空
const mtqxFeedSceneRe = /(^|_)feed/i;
// 首页「猜你喜欢」信息流接口（feedguess…/group/v2/recommend/homepage/city/<id>）
const mtqxHomeFeedRe = /\/group\/v2\/recommend\/homepage\//;
// 外卖首页信息流（wmapi-mt.meituan.com/mtapi/v6/home/feeds/*）
const mtqxWmTabsRe = /\/mtapi\/v6\/home\/feeds\/tabs/;
const mtqxWmRcmdRe = /\/mtapi\/v6\/home\/feeds\/rcmdboard/;
const mtqxWmFeedRe = /\/mtapi\/v6\/home\/feeds\//;
const mtqxMineHide = ["mine_cross_recommend", "mine_serviceV3"];
const mtqxSearchHide = ["EntranceHotwordsV2Hotwords", "EntranceHotwordsV2ContentCard"];
// 首页顶部大促/促销横幅（aggroup/homepage/display 各模块 proxyData.resourcesMap 下）
const mtqxHomeBannerAreas = [
  "newSimplifiedPromotionArea",
  "simplifiedPromotionBannerArea",
  "simplifiedMainPromotionShowgroundArea",
  "simplifiedSidePromotionShowgroundArea"
];

function mtqxLog(s) {
  try {
    console.log("MTQX " + s);
  } catch (e) {}
}

function mtqxIsObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

// 读取 Loon 插件参数（[Argument] 里的开关）。
// 容错：$argument 可能是 undefined / 字符串 / 对象 / JSON 字符串，任何不确定形态一律按“关”处理。
function mtqxSwitchOn(key) {
  let a;
  try {
    a = (typeof $argument === "undefined") ? null : $argument;
  } catch (e) {
    return false;
  }
  if (typeof a === "string") {
    const s = a.trim();
    if (!s) return false;
    if (s === "true") return true;
    if (s.charAt(0) === "{") {
      try {
        a = JSON.parse(s);
      } catch (e) {
        return false;
      }
    } else {
      return new RegExp(key + "\\s*[=:]\\s*(true|1|on)", "i").test(s);
    }
  }
  if (!mtqxIsObj(a)) return false;
  const v = a[key];
  if (v === true || v === 1) return true;
  return typeof v === "string" && /^(true|1|on)$/i.test(v.trim());
}

function mtqxTab(obj) {
  const res = obj && obj.data && obj.data.resource;
  if (!mtqxIsObj(res) || !Array.isArray(res.tabArea)) return false;
  const names = res.tabArea.map(t => (mtqxIsObj(t) ? t.tabName : ""));
  if (!mtqxKeepTabs.every(n => names.indexOf(n) >= 0)) return false;
  const kept = res.tabArea.filter(t => !(mtqxIsObj(t) && mtqxHideTabs.indexOf(t.tabName) >= 0));
  if (kept.length === res.tabArea.length) return false;
  res.tabArea = kept;
  return true;
}

function mtqxFeed(obj) {
  const m = mtqxUrl.match(/\/lycoris\/scene\/([A-Za-z0-9_]+)/);
  if (!m) return false;
  const scene = m[1];
  if (mtqxFeedScenes.indexOf(scene) < 0 && !mtqxFeedSceneRe.test(scene)) {
    mtqxLog("feed 场景 " + scene + " 不在清理列表");
    return false;
  }
  if (!mtqxIsObj(obj) || !Array.isArray(obj.data)) return false;
  obj.data = [];
  obj.bottom = true;
  if (!mtqxIsObj(obj.ext)) obj.ext = {};
  obj.ext.forbidByExp = true;
  return true;
}

// 首页「猜你喜欢」：清空 data/topData/bottomData，置 bottom=true，并写 ext.forbidByExp 指纹；
// 本来就没有内容的响应（自然空 feed）原样放行，不写指纹。
function mtqxHomeFeed(obj) {
  if (!mtqxIsObj(obj)) return false;
  const hasData = Array.isArray(obj.data) && obj.data.length;
  const hasTop = Array.isArray(obj.topData) && obj.topData.length;
  const hasBottom = Array.isArray(obj.bottomData) && obj.bottomData.length;
  if (!hasData && !hasTop && !hasBottom) return false;
  obj.data = [];
  obj.topData = [];
  obj.bottomData = [];
  obj.bottom = true;
  if (!mtqxIsObj(obj.ext)) obj.ext = {};
  obj.ext.forbidByExp = true;
  return true;
}

// 外卖首页信息流 · tabs（wmapi-mt.meituan.com/mtapi/v6/home/feeds/tabs）
// 结构：data.module_list[] 是整块外卖商家卡片（module_id 形如 intent_type_new_page_single_poi_card_11_8008），
// data.json_data.page 控制翻页；data.module_tabs（首页频道 tab）与 data.module_list_header（筛选栏）必须保留。
function mtqxWmTabs(obj) {
  if (!mtqxIsObj(obj) || !mtqxIsObj(obj.data)) return false;
  const d = obj.data;
  let changed = false;
  if (Array.isArray(d.module_list) && d.module_list.length) {
    mtqxLog("外卖首页卡片去掉 " + d.module_list.length + " 个模块");
    d.module_list = [];
    changed = true;
  }
  const page = mtqxIsObj(d.json_data) ? d.json_data.page : null;
  if (mtqxIsObj(page)) {
    if (page.has_next_page !== false) { page.has_next_page = false; changed = true; }
    if (page.has_fallback_card === true) { page.has_fallback_card = false; changed = true; }
  }
  if (!changed) return false;
  if (!mtqxIsObj(obj.ext)) obj.ext = {};
  obj.ext.forbidByExp = true;
  return true;
}

// 外卖首页信息流 · rcmdboard（.../mtapi/v6/home/feeds/rcmdboard）
// 结构：data.module_list[] 里 module_id 以 rcmd_ 开头的是推荐模块（rcmd_horizontal_double_windows = 横排双窗推荐位，
// 内容为「拼好饭精选」等商品流）；wm_home_head_hot_search / wm_home_head_poi_category /
// home_little_fast_bar_component 是热词、分类、快捷栏，保留。
function mtqxWmRcmd(obj) {
  if (!mtqxIsObj(obj) || !mtqxIsObj(obj.data) || !Array.isArray(obj.data.module_list)) return false;
  const list = obj.data.module_list;
  const kept = list.filter(m => !(mtqxIsObj(m) && typeof m.module_id === "string" && m.module_id.indexOf("rcmd_") === 0));
  if (kept.length === list.length) return false;
  mtqxLog("外卖首页推荐位去掉 " + (list.length - kept.length) + " 个模块");
  obj.data.module_list = kept;
  if (!mtqxIsObj(obj.ext)) obj.ext = {};
  obj.ext.forbidByExp = true;
  return true;
}

function mtqxMine(obj) {
  if (!mtqxIsObj(obj) || !Array.isArray(obj.children)) return false;
  let changed = false;
  const kept = obj.children.filter(c => !(mtqxIsObj(c) && mtqxMineHide.indexOf(c.name) >= 0));
  if (kept.length !== obj.children.length) {
    mtqxLog("我的页去掉 " + (obj.children.length - kept.length) + " 个区块");
    obj.children = kept;
    changed = true;
  }
  // 钱包优化：默认关；开关打开时清空「我的钱包」里的金融入口卡片（月付/借钱/备用金/额度），钱包本身与 walletMainPageLink 保留
  if (mtqxSwitchOn("walletOptimize")) {
    obj.children.forEach(c => {
      if (!mtqxIsObj(c) || c.name !== "mine_walletV3") return;
      const w = c.data && c.data.wallet;
      if (mtqxIsObj(w) && Array.isArray(w.bizEntrances) && w.bizEntrances.length) {
        mtqxLog("钱包优化=开，清空 bizEntrances " + w.bizEntrances.length + " 项");
        w.bizEntrances = [];
        changed = true;
      }
    });
  }
  return changed;
}

// 首页横幅：清空 data.modules[*].proxyData.resourcesMap 下的促销横幅 area
function mtqxHome(obj) {
  const mods = obj && obj.data && obj.data.modules;
  if (!Array.isArray(mods)) return false;
  let changed = false;
  mods.forEach(m => {
    if (!mtqxIsObj(m)) return;
    const res = m.proxyData && m.proxyData.resourcesMap;
    if (!mtqxIsObj(res)) return;
    mtqxHomeBannerAreas.forEach(k => {
      if (Array.isArray(res[k]) && res[k].length) {
        mtqxLog("首页模块 " + (m.name || "?") + " 清空 " + k + " " + res[k].length + " 项");
        res[k] = [];
        changed = true;
      }
    });
  });
  return changed;
}

function mtqxDefaultWord(obj) {
  const res = obj && obj.searchIntroduceResponse;
  if (!mtqxIsObj(res)) return false;
  let changed = false;
  const dw = res.defaultWordRes;
  if (mtqxIsObj(dw) && Array.isArray(dw.defaultWordItems) && dw.defaultWordItems.length) {
    dw.defaultWordItems = [];
    changed = true;
  }
  if (Array.isArray(res.HotWordInfos) && res.HotWordInfos.length) {
    res.HotWordInfos = [];
    changed = true;
  }
  return changed;
}

function mtqxHotRecommend(obj) {
  const d = obj && obj.data;
  if (!mtqxIsObj(d) || !Array.isArray(d.segmentsV2)) return false;
  let changed = false;
  const kept = [];
  d.segmentsV2.forEach(s => {
    if (!mtqxIsObj(s) || !Array.isArray(s.hotwordSegments)) {
      kept.push(s);
      return;
    }
    const hs = s.hotwordSegments.filter(h => !(mtqxIsObj(h) && mtqxSearchHide.indexOf(h.pageName) >= 0));
    if (hs.length === s.hotwordSegments.length) {
      kept.push(s);
      return;
    }
    changed = true;
    if (hs.length) {
      s.hotwordSegments = hs;
      kept.push(s);
    }
  });
  if (changed) d.segmentsV2 = kept;
  const b = d.aiSearchBubble;
  if (mtqxIsObj(b) && Array.isArray(b.bubbleTexts) && b.bubbleTexts.length) {
    b.bubbleTexts = [];
    changed = true;
  }
  return changed;
}

function mtqxAiSkill(obj) {
  if (!mtqxIsObj(obj) || typeof obj.data !== "string") return false;
  const d = JSON.parse(obj.data);
  if (!mtqxIsObj(d) || !mtqxIsObj(d.skills) || !Object.keys(d.skills).length) return false;
  d.skills = {};
  obj.data = JSON.stringify(d);
  return true;
}

function mtqxClearArea(root, key) {
  const holders = [root, root && root.data];
  let changed = false;
  holders.forEach(h => {
    if (!mtqxIsObj(h)) return;
    [h.resourcesMap, h.resource].forEach(r => {
      if (mtqxIsObj(r) && Array.isArray(r[key]) && r[key].length) {
        r[key] = [];
        changed = true;
      }
    });
  });
  return changed;
}

(function () {
  const body = typeof $response !== "undefined" && $response ? $response.body : "";
  if (typeof body !== "string" || !body) {
    mtqxLog("无响应体 " + mtqxUrl);
    $done({});
    return;
  }
  let obj;
  try {
    obj = JSON.parse(body);
  } catch (e) {
    mtqxLog("非 JSON，原样放行 " + mtqxUrl);
    $done({});
    return;
  }
  let changed = false;
  let name = "";
  try {
    if (/\/aggroup\/indexTab/.test(mtqxUrl)) { name = "indexTab"; changed = mtqxTab(obj); }
    else if (/\/lycoris\/scene\//.test(mtqxUrl)) { name = "feed"; changed = mtqxFeed(obj); }
    else if (mtqxHomeFeedRe.test(mtqxUrl)) { name = "homeFeed"; changed = mtqxHomeFeed(obj); }
    else if (mtqxWmTabsRe.test(mtqxUrl)) { name = "wmTabs"; changed = mtqxWmTabs(obj); }
    else if (mtqxWmRcmdRe.test(mtqxUrl)) { name = "wmRcmd"; changed = mtqxWmRcmd(obj); }
    else if (mtqxWmFeedRe.test(mtqxUrl)) { name = "wmFeed"; changed = false; }
    else if (/\/usercenter\/display/.test(mtqxUrl)) { name = "usercenter"; changed = mtqxMine(obj); }
    else if (/\/searchpage\/defaultword/.test(mtqxUrl)) { name = "defaultword"; changed = mtqxDefaultWord(obj); }
    else if (/\/searchpage\/hotword\/city\/divide\/hotrecommend\//.test(mtqxUrl)) { name = "hotrecommend"; changed = mtqxHotRecommend(obj); }
    else if (/\/assistant\/getAppClientHornConfig/.test(mtqxUrl)) { name = "hornConfig"; changed = mtqxAiSkill(obj); }
    else if (/\/mop\/entry\/ordercenterUseEntry/.test(mtqxUrl)) { name = "ordercenter"; changed = mtqxClearArea(obj, "ordercenterArea"); }
    else if (/\/mop\/entry\/shoppingCartEntry/.test(mtqxUrl)) { name = "cartEntry"; changed = mtqxClearArea(obj, "topBannerArea"); }
    else if (/\/entryModule\/startupPicture/.test(mtqxUrl)) { name = "startupPicture"; changed = mtqxClearArea(obj, "startupPicArea"); }
    else if (/\/aggroup\/homepage\/display/.test(mtqxUrl)) { name = "homepage"; changed = mtqxHome(obj); }
    else if (/\/api\/entry\/indexLayer/.test(mtqxUrl)) { name = "indexLayer"; changed = mtqxClearArea(obj, "rulesArea"); }
  } catch (e) {
    changed = false;
    mtqxLog(name + " 处理异常: " + e);
  }
  mtqxLog((name || "未匹配") + (changed ? " -> 已改写" : " -> 未命中结构，原样放行"));
  if (changed) $done({ body: JSON.stringify(obj) });
  else $done({});
})();
