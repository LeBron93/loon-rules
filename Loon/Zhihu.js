/*
 * 知乎 App 去广告 · Loon
 *
 * 目标：去掉「自己搜话题 → 点开回答/文章 → 内容下方推荐流里出现的广告」。
 *
 * 抓包结论（2026-12 抓的 704 条 HAR）：
 *   1. 内容页下方的广告不是网页 SSR 出来的（/appview/p/<id> 的 HTML 里 ad 字段计数全 0），
 *      而是 App 原生读接口：
 *        https://www.zhihu.com/api/v4/articles/<id>/recommendation?limit=10&offset=0&...
 *      响应顶层是 ['paging','data','recommend_info','ad_info']，
 *      data(10 条) 是干净的推荐阅读，广告全在 ad_info.adjson（字符串化的 JSON）里：
 *        ad_info.adjson = "{\"ads\":[{广告项 ad_zone_id:1620 ...}]}"
 *      广告项模板是 big_image_plutus / video_plutus，埋点全走 sugar.zhihu.com/plutus_adreaper。
 *      所以这里把 adjson 里的 ads 清空成 []（保留 ad_info 外壳，避免 App 空指针）。
 *   2. api.zhihu.com/next 的每条 data 项带 ad_info:{"data":""} 占位，广告期会在 data 里塞广告串，
 *      这里按原生的空占位形态清掉。
 *   3. commercial_api 系列（开屏 launch_v2 / 顶部 banner / 浮层 / 二楼 / 下拉刷新 / sdk 预取）与
 *      ad-style-service 是商业化投放接口，这里直接返回抓包里实测的「空响应形态」，作为兜底。
 *   4. sugar.zhihu.com 是广告埋点与回调域名，插件里用 [Rule] 整域 REJECT。
 *
 * 已兼容：$argument 缺失 / 字符串 / JSON 串 / 对象；改完 body 会清 content-length 等头；
 *        任何异常一律 $done({}) 放行，不影响知乎正常内容。
 */

(function () {
  "use strict";

  // ---------------------------------------------------------------- 开关
  var GROUPS = {
    contentAd: { on: true },
    nextAd: { on: true },
    commercial: { on: true },
    debug: { on: false }
  };

  // $argument 容错读取：可能 undefined / "contentAd=true&..." / JSON 串 / 对象
  function zhArg(key) {
    var def = GROUPS[key] && GROUPS[key].on;
    var raw = (typeof $argument !== "undefined" && $argument !== null) ? $argument : null;
    if (!raw) return def;

    if (typeof raw === "object") {
      if (Object.prototype.hasOwnProperty.call(raw, key)) return zhBool(raw[key], def);
      return def;
    }
    var s = String(raw);
    var t = s.trim();
    if (t.charAt(0) === "{") {
      try {
        var j = JSON.parse(t);
        if (j && Object.prototype.hasOwnProperty.call(j, key)) return zhBool(j[key], def);
      } catch (e) {}
    }
    var m = t.match(new RegExp("(?:^|[&,;\\s\"'])" + key + "\\s*[=:]\\s*\"?([^&,;\\s\"']+)"));
    if (m) return zhBool(m[1], def);
    if (Object.prototype.hasOwnProperty.call(raw, key)) return zhBool(raw[key], def);
    return def;
  }

  function zhBool(v, def) {
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0;
    var s = String(v).trim().toLowerCase();
    if (s === "true" || s === "1" || s === "on" || s === "yes") return true;
    if (s === "false" || s === "0" || s === "off" || s === "no") return false;
    return def;
  }

  function zhLog(msg) {
    try {
      console.log("【知乎去广告】" + msg);
    } catch (e) {}
  }

  // 通知（只用于自检，4 秒内最多一条）
  function zhNotify(sub, body) {
    try {
      var now = Date.now();
      var last = parseInt(($persistentStore.read("zhihu_ad_notice_at") || "0"), 10) || 0;
      if (now - last < 4000) return;
      $persistentStore.write(String(now), "zhihu_ad_notice_at");
      $notification.post("知乎去广告", sub, body);
    } catch (e) {}
  }

  function zhCleanHeaders(h) {
    var out = {};
    if (h && typeof h === "object") {
      var keys = Object.keys(h);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        var low = k.toLowerCase();
        if (low === "content-length" || low === "content-encoding" || low === "transfer-encoding" ||
            low === "etag" || low === "content-md5") continue;
        out[k] = h[k];
      }
    }
    return out;
  }

  function zhIsObj(v) {
    return v !== null && typeof v === "object" && !Array.isArray(v);
  }

  // 判断一条数据是不是广告载荷（知乎广告项一定带 ad_zone_id / za_ad_info）
  function zhLooksAd(v) {
    if (!zhIsObj(v)) return false;
    return v.ad_zone_id !== undefined || v.za_ad_info !== undefined || v.za_ad_info_json !== undefined ||
           v.ad_zone !== undefined;
  }

  // -------------------------------------------------- adjson 字符串里的广告剥离
  // 返回值：新的字符串；null = 没改动
  function zhStripAdsFromJson(str) {
    var t = String(str).trim();
    if (t.charAt(0) !== "{") return null;
    var j;
    try {
      j = JSON.parse(t);
    } catch (e) {
      return null;
    }
    if (!zhIsObj(j)) return null;

    var hit = false;
    if (Array.isArray(j.ads) && j.ads.length > 0) {
      j.ads = [];
      hit = true;
    }
    // 兜底：万一某天广告塞进了 data / items / list / feed
    var lanes = ["data", "items", "list", "feed", "cards"];
    for (var i = 0; i < lanes.length; i++) {
      var k = lanes[i];
      if (Array.isArray(j[k]) && j[k].length > 0) {
        var kept = [];
        for (var n = 0; n < j[k].length; n++) {
          if (zhLooksAd(j[k][n])) {
            hit = true;
          } else {
            kept.push(j[k][n]);
          }
        }
        if (kept.length !== j[k].length) j[k] = kept;
      }
    }
    return hit ? JSON.stringify(j) : null;
  }

  // ------------------------------------------------------------ ad_info 清理
  // ad_info 可能是 {adjson:"<json>"} / {data:"<json>"} / {ads:[...]} / 数组 / 字符串
  // 返回：真 = 改过
  function zhCleanAdInfo(ad, tag) {
    var changed = false;

    if (typeof ad === "string") {
      if (!ad) return false;
      var ns = zhStripAdsFromJson(ad);
      if (ns === null) return false;
      zhLog(tag + " ad_info 字符串清空");
      return true; // 调用方负责替换字符串本身
    }

    if (Array.isArray(ad)) {
      for (var i = ad.length - 1; i >= 0; i--) {
        if (zhLooksAd(ad[i])) {
          ad.splice(i, 1);
          changed = true;
        } else if (zhCleanAdInfo(ad[i], tag)) {
          changed = true;
        }
      }
      return changed;
    }

    if (!zhIsObj(ad)) return false;

    var inner = ["adjson", "data", "json", "ads_json"];
    for (var k = 0; k < inner.length; k++) {
      var key = inner[k];
      var val = ad[key];
      if (typeof val === "string" && val.length > 0) {
        var nv = zhStripAdsFromJson(val);
        if (nv !== null) {
          ad[key] = nv;
          changed = true;
          zhLog(tag + " ad_info." + key + " 里的 ads 清空");
        }
      } else if (Array.isArray(val) && val.some(zhLooksAd)) {
        ad[key] = val.filter(function (x) { return !zhLooksAd(x); });
        changed = true;
        zhLog(tag + " ad_info." + key + " 广告项剔除");
      }
    }

    if (Array.isArray(ad.ads) && ad.ads.length > 0) {
      ad.ads = [];
      changed = true;
      zhLog(tag + " ad_info.ads 清空");
    }

    // 剩下的子对象再走一层（比如 ads 里嵌 creative）
    var keys = Object.keys(ad);
    for (var m = 0; m < keys.length; m++) {
      var kk = keys[m];
      if (kk === "adjson" || kk === "data" || kk === "json" || kk === "ads_json" || kk === "ads") continue;
      var sub = ad[kk];
      if (sub && typeof sub === "object") {
        if (Array.isArray(sub)) {
          for (var n = sub.length - 1; n >= 0; n--) {
            if (zhLooksAd(sub[n])) {
              sub.splice(n, 1);
              changed = true;
            }
          }
        } else if (zhCleanAdInfo(sub, tag)) {
          changed = true;
        }
      }
    }
    return changed;
  }

  // 通用深度清理：找 ad_info / adInfo / 数组里的广告项
  var zhNodes = 0;
  function zhWalk(node, depth, tag) {
    if (depth > 8 || zhNodes > 40000) return false;
    if (node === null || typeof node !== "object") return false;
    zhNodes++;

    var hit = false;
    if (Array.isArray(node)) {
      for (var i = node.length - 1; i >= 0; i--) {
        if (zhLooksAd(node[i])) {
          node.splice(i, 1);
          hit = true;
          zhLog(tag + " 列表中剔除广告项");
          continue;
        }
        if (zhWalk(node[i], depth + 1, tag)) hit = true;
      }
      return hit;
    }

    var keys = Object.keys(node);
    for (var m = 0; m < keys.length; m++) {
      var k = keys[m];
      if (k === "ad_info" || k === "adInfo" || k === "adinfo") {
        if (zhCleanAdInfo(node[k], tag)) hit = true;
        continue;
      }
      var v = node[k];
      if (v !== null && typeof v === "object") {
        if (zhWalk(v, depth + 1, tag)) hit = true;
      }
    }
    return hit;
  }

  // ------------------------------------------------ 商业化接口的「空响应形态」
  // 全部取自真实抓包（无广告时服务器就是这样返回的），App 能正常解析
  var EMPTY_LAUNCH = "{\"launch\":\"{\\\"ads\\\":[]}\",\"search_eggs\":\"{\\\"ads\\\":[]}\"}";
  var EMPTY_BANNER = "{\"banner\":\"{\\\"ads\\\":[]}\"}";
  var EMPTY_SDK = "{\"timer\":600,\"sdk\":[]}";

  function zhEmptyCommercial(url) {
    if (/\/commercial_api\/(real_time_)?launch_v2/i.test(url)) return EMPTY_LAUNCH;
    if (/\/commercial_api\/banners/i.test(url)) return EMPTY_BANNER;
    if (/\/commercial_api\/sdk\/prefetch/i.test(url)) return EMPTY_SDK;
    return "{}";
  }

  // --------------------------------------------------------------- 主流程
  var url = "";
  try {
    url = String(($request && $request.url) || ($response && $response.url) || "");
  } catch (e) {}
  var headers = (($response && $response.headers) || {});
  var tag = zhTag(url);

  // A. 商业化投放接口：整包换成空响应
  if (/^https?:\/\/api\.zhihu\.com\/(commercial_api|ad-style-service)\//i.test(url)) {
    if (!zhArg("commercial")) {
      zhLog(tag + " 商业化兜底 已关闭，放行");
      $done({});
      return;
    }
    var emptyBody = zhEmptyCommercial(url);
    zhLog(tag + " 商业化接口返回空响应 " + emptyBody);
    if (zhArg("debug")) zhNotify(tag, "商业化接口已置空");
    $done({ body: emptyBody, headers: zhCleanHeaders(headers) });
    return;
  }

  // B. 内容推荐位 / next 接口：清 ad_info
  var isZhihu = /zhihu\.com/i.test(url);
  // 只认 /recommendation 这个路径段（排除 search/clicked_recommendation 这类无关接口）
  var isRec = isZhihu && /\/recommendation(\?|$|\/)/i.test(url);
  var isNext = isZhihu && /\/next(\?|$)/i.test(url);

  if (isRec && !zhArg("contentAd")) {
    zhLog(tag + " 内容推荐位去广告 已关闭，放行");
    $done({});
    return;
  }
  if (isNext && !zhArg("nextAd")) {
    zhLog(tag + " next 接口去广告 已关闭，放行");
    $done({});
    return;
  }
  if (!isRec && !isNext) {
    zhLog(tag + " 非目标接口，放行");
    $done({});
    return;
  }

  var body = ($response && $response.body) || "";
  if (typeof body !== "string" || body.length < 2) {
    zhLog(tag + " 响应体为空，放行");
    $done({});
    return;
  }

  var json;
  try {
    json = JSON.parse(body);
  } catch (e) {
    zhLog(tag + " 响应不是 JSON，放行");
    $done({});
    return;
  }

  var changed = false;
  try {
    changed = zhWalk(json, 0, tag);
  } catch (e) {
    zhLog(tag + " 清理异常：" + e);
    $done({});
    return;
  }

  if (!changed) {
    zhLog(tag + " 本次响应没有广告");
    $done({});
    return;
  }

  var out = "";
  try {
    out = JSON.stringify(json);
  } catch (e) {
    zhLog(tag + " 回写失败，放行");
    $done({});
    return;
  }
  if (!out || out.length < 2) {
    zhLog(tag + " 回写结果为空，放行");
    $done({});
    return;
  }

  zhLog(tag + " 已去广告，body " + body.length + " → " + out.length);
  if (zhArg("debug")) zhNotify(tag, "已清理广告，body " + body.length + " → " + out.length);
  $done({ body: out, headers: zhCleanHeaders(headers) });

  // ------------------------------------------------------------ 小工具
  function zhTag(u) {
    try {
      if (/commercial_api|ad-style-service/i.test(u)) {
        var m = u.match(/(?:commercial_api|ad-style-service)\/([^?#]*)/i);
        return "商业化." + (m ? m[1] : "?");
      }
      if (/recommendation/i.test(u)) {
        var r = u.match(/v4\/([a-z_]+)\//i);
        return "推荐位." + (r ? r[1] : "?");
      }
      if (/\/next(\?|$)/i.test(u)) return "next";
      return "其它";
    } catch (e) {
      return "?";
    }
  }
})();
