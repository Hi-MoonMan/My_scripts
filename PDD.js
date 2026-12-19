// 拼多多百亿补贴会员打卡 · Loon 1.4.0
// 原作者：TG@ZenMoFiShi / Patato-H
// 仅用于本人账号。不要分享 Cookie、Token 或完整请求日志。

const KEY = "pdd_checkin_v1";
const HOST = "https://m.pinduoduo.net";
const BASE = HOST + "/proxy/api/api/brand-burberry/bybt_point/";
const PAGE = HOST + "/tandy_vase.html?__rp_name=xbrand_points_landing&access_from=home&anchor_module=point_sign_module";
const HINT = "请开启插件的 capture 开关，打开百亿补贴会员打卡页；保存成功后关闭开关。";

function log(text) {
  console.log("[拼多多打卡 · Loon] " + text);
}

function notify(text) {
  log(text);
  try {
    $notification.post("拼多多打卡", "", text);
  } catch (_) {
    // 通知不可用时仍可查看脚本日志。
  }
}

function read() {
  const raw = $persistentStore.read(KEY);
  if (!raw) return null;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return null;
  }
}

function getArgs() {
  if (typeof $argument === "undefined" || !$argument) return {};
  if (typeof $argument === "object") return $argument;
  const args = Object.create(null);
  for (const item of String($argument).trim().split("&")) {
    const i = item.indexOf("=");
    if (i > 0) args[item.slice(0, i).trim()] = item.slice(i + 1).trim();
  }
  return args;
}

function capture(req) {
  const url = req.url;
  const api = /^https:\/\/api\.pinduoduo\.com\/api\//i.test(url);
  const web = /^https:\/\/(?:m\.pinduoduo\.net|mobile\.yangkeduo\.com)\//i.test(url);
  if (!api && !web) return;

  const headers = Object.create(null);
  for (const [name, value] of Object.entries(req.headers || {})) {
    headers[name.toLowerCase()] = String(value || "");
  }

  const cookies = Object.create(null);
  for (const item of (headers.cookie || "").split(";")) {
    const i = item.indexOf("=");
    if (i > 0) cookies[item.slice(0, i).trim()] = item.slice(i + 1).trim();
  }

  const queryUid = (url.match(/[?&]pdduid=([1-9]\d*)(?:[&#]|$)/) || [])[1];
  const cookieUid = cookies.pdd_user_id;
  if (queryUid && cookieUid && queryUid !== cookieUid) {
    log("请求里的两个账号标识不一致，未保存。");
    return;
  }

  const uid = queryUid || cookieUid || "";
  const token = (headers.accesstoken || "").trim() ||
    (web ? cookies.PDDAccessToken || "" : "");
  const validUid = /^[1-9]\d*$/.test(uid);

  log("获取规则已触发：" + url.split("/")[2] +
    "；UID=" + (validUid ? "有" : "无") +
    "；Token=" + (token ? "有" : "无"));

  // 必须来自同一条请求，不和旧记录拼接。
  if (!validUid || !token) return;

  const old = read();
  const same = old?.uid === uid && old?.token === token;
  const s = { uid, token };

  // 只在同一账号、同一令牌时保留可选字段。
  if (web && cookies.pdd_user_uin) s.uin = cookies.pdd_user_uin;
  else if (same && old.uin) s.uin = old.uin;

  if (web && /iPhone|iPad|Android/i.test(headers["user-agent"] || "")) {
    s.ua = headers["user-agent"];
  } else if (same && old.ua) {
    s.ua = old.ua;
  }

  if (JSON.stringify(old) === JSON.stringify(s)) {
    log("本机已保存相同的登录信息。");
    return;
  }
  if (!$persistentStore.write(JSON.stringify(s), KEY)) {
    notify("登录信息保存失败，请检查 Loon 脚本日志。");
    return;
  }
  if (same) log("登录信息已保存，可关闭 capture。");
  else notify("登录信息已保存。请关闭 capture，再运行「拼多多-手动打卡」。");
}

function post(s, action) {
  const headers = {
    "Content-Type": "application/json",
    Cookie: "PDDAccessToken=" + s.token + "; pdd_user_id=" + s.uid +
      (s.uin ? "; pdd_user_uin=" + s.uin : ""),
    Origin: HOST,
    Referer: PAGE,
    "p-mode": "1"
  };
  if (s.ua) headers["User-Agent"] = s.ua;

  const body = action === "index"
    ? { access_from: "home", isPostRisk: true }
    : { is_draw: false, isPostRisk: true };

  return new Promise((resolve, reject) => {
    $httpClient.post({
      url: BASE + action + "?pdduid=" + encodeURIComponent(s.uid),
      headers,
      body: JSON.stringify(body),
      timeout: 18,
      "auto-redirect": false,
      "auto-cookie": false
    }, (err, res, raw) => {
      if (err || !res) return reject("网络请求失败");
      const status = Number(res.status ?? res.statusCode);
      log(action + " HTTP " + (Number.isFinite(status) ? status : "未知"));

      let data;
      try { data = JSON.parse(raw); } catch (_) {}
      const code = Number(data?.error_code ?? data?.errorCode ?? 0);

      if (status === 401 || [40001, 40003, 43058].includes(code)) {
        const current = read();
        if (current?.uid === s.uid && current?.token === s.token) {
          $persistentStore.write("", KEY);
        }
        return reject("登录已失效。" + HINT);
      }
      if ([54001, 54002, 54003, 43042, 10018].includes(code)) {
        return reject("服务端要求验证，请在拼多多 App 内操作。");
      }
      if (!data || status !== 200 || data.success === false || code) {
        const message = data?.error_msg || data?.errorMsg || data?.message || "";
        if (/已打卡|已签到/.test(message)) return reject("今日已打卡");
        return reject("接口未返回成功，错误码 " + (code || status || "未知"));
      }
      resolve(data.result || data.data || {});
    });
  });
}

function state(data) {
  const sign = data.signIn || data.sign_in || {};
  const items = sign.sevenSignItemList || sign.seven_sign_item_list;
  const list = Array.isArray(items) ? items : [];
  const today = list.find(x => x?.todayItem || x?.today_item) ||
    list.find(x => x && [0, 3].includes(Number(x.status)));

  if (today?.isDraw || today?.is_draw) return "抽奖日，已跳过";
  const flag = Number(today
    ? (today.status ?? -1)
    : (sign.signBtnStatus ?? sign.sign_btn_status ?? -1));

  if (flag === 0) return "可打卡";
  if (today ? [1, 3].includes(flag) : flag > 0) return "今日已打卡";
  return "暂未确认打卡状态，未自动提交";
}

async function main() {
  const args = getArgs();
  const req = typeof $request !== "undefined" ? $request : null;

  if (req && typeof req.url === "string") {
    if (args.mode !== "capture") {
      log("请求规则已触发，但未收到 mode=capture；未读取请求头。");
      return;
    }
    if (/^(true|1)$/i.test(String(args.capture).trim())) capture(req);
    return;
  }

  if (args.mode !== "checkin") {
    log("未收到 mode=checkin；未发起网络请求。");
    return;
  }

  const s = read();
  if (!s?.uid || !s?.token) {
    notify("本机登录信息不完整，未发起打卡请求。" + HINT);
    return;
  }

  let phase = "查询打卡状态";
  try {
    const first = await post(s, "index");
    const currentState = state(first);
    if (currentState !== "可打卡") return notify(currentState);

    const current = read();
    if (current?.uid !== s.uid || current?.token !== s.token) {
      return notify("本机登录信息已变更，已停止打卡。");
    }

    phase = "提交打卡";
    await post(s, "manual_sign");

    phase = "复查打卡状态";
    await new Promise(resolve => setTimeout(resolve, 1000));
    const last = await post(s, "index");
    notify(state(last) === "今日已打卡" ? "打卡成功" : "已提交，请在 App 内确认。");
  } catch (error) {
    const reason = typeof error === "string" ? error : "脚本执行异常";
    notify(phase + " · " + reason +
      (phase === "复查打卡状态" ? "。打卡请求已提交，请在 App 内确认。" : ""));
  }
}

main().catch(() => log("脚本执行异常，未输出请求内容。"))
  .finally(() => $done());
