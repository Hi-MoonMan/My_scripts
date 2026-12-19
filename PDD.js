// 拼多多百亿补贴会员打卡 · Loon
// 仅用于本人账号。登录信息保存在 Loon 本地存储。
// 首次获取登录信息时，将插件输入 capture 设置为 true，获取成功后改回 false。

const key = "pdd_checkin_v1";
const host = "https://m.pinduoduo.net";
const base = host + "/proxy/api/api/brand-burberry/bybt_point/";
const defaultPage =
  host +
  "/tandy_vase.html?__rp_name=xbrand_points_landing&access_from=home&anchor_module=point_sign_module";

let phase = "读取登录状态";

function log(text) {
  console.log("[拼多多打卡·Loon] " + text);
}

function notify(status, detail) {
  const content = [status, detail].filter(Boolean).join("\n");
  log(content);
  try {
    $notification.post("拼多多打卡", "", content);
  } catch (e) {
    log("通知调用失败，请查看 Loon 控制台。");
  }
}

function readState() {
  try {
    return JSON.parse($persistentStore.read(key) || "null");
  } catch (e) {
    return null;
  }
}

function captureEnabled() {
  return String($persistentStore.read("capture") || "")
    .trim()
    .toLowerCase() === "true";
}

function updateLogin(request) {
  if (!captureEnabled()) return;

  const url = String(request.url || "");
  const isApi = /^https:\/\/api\.pinduoduo\.com\/api\//i.test(url);
  const allowed =
    isApi ||
    /^https:\/\/(?:m\.pinduoduo\.net|mobile\.yangkeduo\.com)\//i.test(url);

  if (!allowed) return;

  const headers = request.headers || {};
  const h = Object.create(null);

  Object.keys(headers).forEach(function (name) {
    h[String(name).toLowerCase()] = String(headers[name] || "");
  });

  const cookies = Object.create(null);
  (h.cookie || "").split(";").forEach(function (entry) {
    const i = entry.indexOf("=");
    if (i > 0) {
      cookies[entry.slice(0, i).trim()] = entry.slice(i + 1).trim();
    }
  });

  const urlUidMatch = url.match(/[?&]pdduid=([1-9]\d*)(?:[&#]|$)/);
  const rawUid = (urlUidMatch && urlUidMatch[1]) || cookies.pdd_user_id || "";
  const uid = /^[1-9]\d*$/.test(rawUid) ? rawUid : "";

  const token =
    String(h.accesstoken || "").trim() ||
    (!isApi ? String(cookies.PDDAccessToken || "") : "");

  const old = readState() || {};
  const accountChanged = !!(uid && old.uid && uid !== old.uid);
  const saved = accountChanged ? {} : Object.assign({}, old);

  if (uid) saved.uid = uid;
  if (token) saved.token = token;

  if (!isApi && cookies.pdd_user_uin) {
    saved.uin = cookies.pdd_user_uin;
  }

  if (!isApi && /iPhone|iPad|Android/i.test(h["user-agent"] || "")) {
    saved.ua = h["user-agent"];
  }

  if ((h["anti-token"] || "").length >= 20) {
    saved.anti = h["anti-token"];
  }

  const referer = h.referer || "";
  if (
    referer.indexOf(host + "/") === 0 &&
    /xbrand_points_landing|tandy_vase/.test(referer)
  ) {
    saved.page = referer;
  }

  if (JSON.stringify(old) === JSON.stringify(saved)) return;

  const ok = $persistentStore.write(JSON.stringify(saved), key);
  if (!ok) {
    notify("登录信息保存失败");
    return;
  }

  if (
    saved.uid &&
    saved.token &&
    (!old.uid || !old.token || accountChanged || old.token !== saved.token)
  ) {
    notify(
      old.token ? "登录信息已更新" : "登录信息获取成功",
      "请将插件输入 capture 改回 false。"
    );
  }
}

function post(saved, endpoint) {
  log(phase + "…");

  const headers = {
    "Content-Type": "application/json",
    Cookie:
      "PDDAccessToken=" +
      saved.token +
      "; pdd_user_id=" +
      saved.uid +
      (saved.uin ? "; pdd_user_uin=" + saved.uin : ""),
    Origin: host,
    Referer: saved.page || defaultPage,
    "p-mode": "1"
  };

  if (saved.ua) headers["User-Agent"] = saved.ua;
  if (saved.anti) headers["anti-token"] = saved.anti;

  const body =
    endpoint === "index"
      ? { access_from: "home" }
      : { is_draw: false };

  body.isPostRisk = true;

  return new Promise(function (resolve, reject) {
    $httpClient.post(
      {
        url:
          base +
          endpoint +
          "?pdduid=" +
          encodeURIComponent(saved.uid),
        headers: headers,
        body: JSON.stringify(body),
        timeout: 18000,
        "auto-redirect": false,
        "auto-cookie": false
      },
      function (error, response, raw) {
        if (error || !response) {
          reject("网络请求失败");
          return;
        }

        let data;
        try {
          data = JSON.parse(raw);
        } catch (e) {
          data = null;
        }

        const code = Number(
          data
            ? (data.error_code != null
                ? data.error_code
                : data.errorCode || 0)
            : 0
        );

        if (response.status === 401 || [40001, 40003, 43058].indexOf(code) >= 0) {
          const current = readState();
          if (current && current.token === saved.token) {
            $persistentStore.write(null, key);
          }
          reject("登录已失效。请重新开启 capture 获取登录信息。");
          return;
        }

        if ([54001, 54002, 54003, 43042, 10018].indexOf(code) >= 0) {
          reject("请在拼多多内完成验证");
          return;
        }

        if (!data && response.status === 200) {
          reject("未收到有效的 JSON 响应，请在拼多多内确认");
          return;
        }

        if (
          !data ||
          response.status !== 200 ||
          data.success === false ||
          code
        ) {
          const message =
            data && (data.error_msg || data.errorMsg || data.message)
              ? data.error_msg || data.errorMsg || data.message
              : "";

          if (/已打卡|已签到/.test(message)) {
            reject("今日已打卡");
            return;
          }

          reject("请求失败，请在拼多多内查看；错误码 " + (code || response.status));
          return;
        }

        resolve(data.result || data.data || {});
      }
    );
  });
}

function getStatus(result) {
  const sign = result.signIn || result.sign_in || {};
  const list = sign.sevenSignItemList || sign.seven_sign_item_list || [];

  let today = null;
  for (let i = 0; i < list.length; i++) {
    if (list[i].todayItem || list[i].today_item) {
      today = list[i];
      break;
    }
  }

  if (!today) {
    for (let j = 0; j < list.length; j++) {
      if ([0, 3].indexOf(Number(list[j].status)) >= 0) {
        today = list[j];
        break;
      }
    }
  }

  if (today && (today.isDraw || today.is_draw)) {
    return "抽奖日，已跳过";
  }

  const value = Number(
    today
      ? (today.status != null ? today.status : -1)
      : (sign.signBtnStatus != null
          ? sign.signBtnStatus
          : sign.sign_btn_status != null
            ? sign.sign_btn_status
            : -1)
  );

  if (value === 0) return "可打卡";
  if (today ? [1, 3].indexOf(value) >= 0 : value > 0) {
    return "今日已打卡";
  }

  return "暂未确认打卡状态";
}

function makeSummary(result) {
  const sign = result.signIn || result.sign_in || {};
  const pointValue =
    result.point != null ? result.point : result.userPoint;
  const daysValue =
    sign.signInStatus != null ? sign.signInStatus : sign.sign_in_status;

  const point = /^\d{1,12}$/.test(String(pointValue))
    ? "积分 " + Number(pointValue)
    : "";

  const days = /^\d{1,12}$/.test(String(daysValue))
    ? "连续打卡 " + Number(daysValue) + " 天"
    : "";

  return [point, days].filter(Boolean).join("\n");
}

async function runCheckin() {
  const saved = readState();

  if (!saved || !saved.uid || !saved.token) {
    notify(
      "登录信息不完整，未发起打卡请求",
      "请将插件输入 capture 设为 true，打开拼多多百亿补贴会员打卡页；获取成功后改回 false。"
    );
    return;
  }

  phase = "查询打卡状态";
  const first = await post(saved, "index");
  const status = getStatus(first);

  if (status !== "可打卡") {
    notify(status, makeSummary(first));
    return;
  }

  const latest = readState();
  if (
    !latest ||
    latest.uid !== saved.uid ||
    latest.token !== saved.token
  ) {
    notify("账号登录信息已变化，已停止打卡");
    return;
  }

  phase = "提交打卡";
  await post(saved, "manual_sign");

  phase = "复查打卡状态";
  await new Promise(function (resolve) {
    setTimeout(resolve, 1000);
  });

  const last = await post(saved, "index");
  if (getStatus(last) !== "今日已打卡") {
    notify("已提交，请在拼多多内确认");
    return;
  }

  notify("打卡成功", makeSummary(last));
}

// Loon 的 HTTP 请求脚本需要调用 $done({}) 才会放行原请求。
const isRequestScript =
  typeof $request !== "undefined" &&
  $request &&
  typeof $request.url === "string";

if (isRequestScript) {
  try {
    updateLogin($request);
  } catch (e) {
    log("获取登录信息时发生异常，本次请求继续放行。");
  }
  $done({});
} else {
  runCheckin()
    .catch(function (error) {
      const reason =
        typeof error === "string" ? error : "脚本执行异常";
      const extra =
        phase === "复查打卡状态"
          ? "打卡请求已提交，请在拼多多内确认。"
          : "";
      notify(phase + "失败：" + reason, extra);
    })
    .finally(function () {
      $done();
    });
}
