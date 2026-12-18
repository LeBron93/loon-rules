// 美团 App 净化 · Loon 版
// 移植自 Quantumult X：ZenmoFeiShi/Qx 的 MT.snippet + MT.js
// 差异：在 QX 原逻辑上额外做了几处“界面精简”：待收货/待使用等信息流 scene、我的页的「我的服务」区块、
// 订单页顶部免单横幅、饿了么/购物车横幅等；钱包原样保留。
// 逻辑与 QX 原脚本一致，只额外加了 console.log（前缀 MTQX）便于在 Loon 日志里核对是否命中。

const mtqxUrl = (typeof $request !== "undefined" && $request && $request.url) || "";
const mtqxHideTabs = ["video", "xiaotuan"];
const mtqxKeepTabs = ["homepage", "mine"];
const mtqxFeedScenes = ["gwc_feed1_2265", "personalcenter_2154", "dsh_feed_2506"];
// 兜底：scene 名里带 feed 的（dsh_feed_2506 之外的待收货/待使用、我的页等信息流分页场景）一并清空
const mtqxFeedSceneRe = /(^|_)feed/i;
const mtqxMineHide = ["mine_cross_recommend", "mine_serviceV3"];
const mtqxSearchHide = ["EntranceHotwordsV2Hotwords", "EntranceHotwordsV2ContentCard"];

function mtqxLog(s) {
  try {
    console.log("MTQX " + s);
  } catch (e) {}
}

function mtqxIsObj(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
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

function mtqxMine(obj) {
  if (!mtqxIsObj(obj) || !Array.isArray(obj.children)) return false;
  const kept = obj.children.filter(c => !(mtqxIsObj(c) && mtqxMineHide.indexOf(c.name) >= 0));
  if (kept.length === obj.children.length) return false;
  const drop = obj.children.length - kept.length;
  obj.children = kept;
  mtqxLog("我的页去掉 " + drop + " 个区块");
  return true;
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
    else if (/\/usercenter\/display/.test(mtqxUrl)) { name = "usercenter"; changed = mtqxMine(obj); }
    else if (/\/searchpage\/defaultword/.test(mtqxUrl)) { name = "defaultword"; changed = mtqxDefaultWord(obj); }
    else if (/\/searchpage\/hotword\/city\/divide\/hotrecommend\//.test(mtqxUrl)) { name = "hotrecommend"; changed = mtqxHotRecommend(obj); }
    else if (/\/assistant\/getAppClientHornConfig/.test(mtqxUrl)) { name = "hornConfig"; changed = mtqxAiSkill(obj); }
    else if (/\/mop\/entry\/ordercenterUseEntry/.test(mtqxUrl)) { name = "ordercenter"; changed = mtqxClearArea(obj, "ordercenterArea"); }
    else if (/\/mop\/entry\/shoppingCartEntry/.test(mtqxUrl)) { name = "cartEntry"; changed = mtqxClearArea(obj, "topBannerArea"); }
    else if (/\/entryModule\/startupPicture/.test(mtqxUrl)) { name = "startupPicture"; changed = mtqxClearArea(obj, "startupPicArea"); }
  } catch (e) {
    changed = false;
    mtqxLog(name + " 处理异常: " + e);
  }
  mtqxLog((name || "未匹配") + (changed ? " -> 已改写" : " -> 未命中结构，原样放行"));
  if (changed) $done({ body: JSON.stringify(obj) });
  else $done({});
})();
