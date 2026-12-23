const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { App, HTTP } = require("koishi");
const { apply, name, Config } = require("../lib/index.js");

const items = (n = 1) =>
  Array.from({ length: n }, (_, i) => ({
    pid: i + 1,
    urls: {
      regular: `mock://img-${i + 1}`,
      small: `mock://img-${i + 1}-s`,
    },
  }));

const requests = [];
const hangingResponses = [];

function sendJson(res, payload, status = 200) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(payload));
}

const routes = {
  "/ok": (req, res) => sendJson(res, { error: "", data: items(1) }),
  "/empty": (req, res) => sendJson(res, { error: "", data: [] }),
  "/api-error": (req, res) =>
    sendJson(res, { error: "upstream says no", data: [] }),
  "/err500": (req, res) => {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("boom");
  },
  "/badjson": (req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end("{bad");
  },
  "/html": (req, res) => {
    res.writeHead(200, { "Content-Type": "text/html" });
    res.end("<html>oops</html>");
  },
  "/nulljson": (req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end("null");
  },
  "/nourls": (req, res) => sendJson(res, { data: [{ pid: 1 }] }),
  "/emptyurls": (req, res) => sendJson(res, { data: [{ pid: 1, urls: {} }] }),
  "/objectdata": (req, res) => sendJson(res, { data: {} }),
  "/slow": (req, res) =>
    setTimeout(() => sendJson(res, { error: "", data: items(1) }), 100),
  "/hang": (req, res) => hangingResponses.push(res),
  "/neko": (req, res) =>
    sendJson(res, { success: true, message: "mock://neko" }),
  "/neko500": (req, res) => {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("boom");
  },
  "/neko-hang": (req, res) => hangingResponses.push(res),
};

const server = http.createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    const url = new URL(req.url, "http://127.0.0.1");
    requests.push({
      method: req.method,
      path: url.pathname,
      search: url.search,
      body: Buffer.concat(chunks).toString("utf8"),
    });
    const handler = routes[url.pathname];
    if (handler) return handler(req, res);
    sendJson(res, { error: "not found", data: [] }, 404);
  });
});

let baseUrl = "";

test.before(async () => {
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  for (const res of hangingResponses.splice(0)) {
    try {
      res.destroy();
    } catch {}
  }
  server.closeAllConnections?.();
  server.close();
});

function createConfig(overrides = {}) {
  const base = {
    provider: "lolicon",
    common: { maxUsage: 10, requestTimeout: 1000 },
    lolicon: {
      allowR18: false,
      apiUrl: `${baseUrl}/ok`,
      defaultPicSize: "regular",
    },
    custom: { apiUrl: "" },
    nekobot: {
      apiUrl: `${baseUrl}/neko`,
      defaultTag: "neko",
      notice: "",
    },
    behavior: { useFigure: false, replyNumber: 1 },
    humor: { longPicWarning: false, longPicAddress: "" },
  };
  return {
    ...base,
    ...overrides,
    common: { ...base.common, ...(overrides.common || {}) },
    lolicon: { ...base.lolicon, ...(overrides.lolicon || {}) },
    nekobot: { ...base.nekobot, ...(overrides.nekobot || {}) },
    behavior: { ...base.behavior, ...(overrides.behavior || {}) },
    humor: { ...base.humor, ...(overrides.humor || {}) },
  };
}

function createHarness(config) {
  const app = new App();
  app.plugin(HTTP, {});
  const sent = [];
  app.plugin({ name, apply, Config }, config);
  const command = app.$commander.get("setu");
  assert.ok(command, "setu 指令应已注册");
  let seq = 0;

  function createSession() {
    const id = `tester-${++seq}`;
    return {
      userId: id,
      username: id,
      author: { nickname: "Tester" },
      text(template, params = []) {
        return params.length ? `${template}|${params.join(",")}` : template;
      },
      async send(message) {
        sent.push(message);
      },
    };
  }

  async function run(input) {
    const parsed = command.parse(input);
    parsed.session = createSession();
    const started = performance.now();
    const result = parsed.error
      ? `PARSE_ERROR:${parsed.error}`
      : await command.execute(parsed);
    return { parsed, result, ms: performance.now() - started };
  }

  return { app, run, sent, command };
}

test("配置 Schema 默认请求超时为 15000 毫秒", () => {
  const normalized = Config({});
  assert.equal(normalized.common.requestTimeout, 15000);
});

test("真实 Koishi + 本地模拟 HTTP：正常响应返回图片并带上查询参数", async () => {
  requests.length = 0;
  const env = createHarness(createConfig());
  const { result } = await env.run("setu");
  await env.app.stop();

  assert.equal(result, '<image url="mock://img-1"/>');
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, "POST");
  assert.equal(requests[0].path, "/ok");
  const body = JSON.parse(requests[0].body);
  assert.deepEqual(body, {
    r18: 0,
    num: 1,
    size: "regular",
    excludeAI: true,
  });
});

test("异常响应：空数据、API 报错、HTTP 500、坏 JSON 与 HTML 均返回错误提示", async () => {
  requests.length = 0;
  const cases = [
    ["/empty", /没有找到符合条件的图片/],
    ["/api-error", /upstream says no/],
    ["/err500", /HTTP error! Internal Server Error/],
    ["/badjson", /HTTP error!/],
    ["/html", /没有找到符合条件的图片/],
  ];
  for (const [path, expected] of cases) {
    const env = createHarness(
      createConfig({ lolicon: { apiUrl: `${baseUrl}${path}` } }),
    );
    const { result } = await env.run("setu");
    await env.app.stop();
    assert.match(result, expected, path);
  }
  assert.equal(requests.length, 5);
});

test("坏响应结构：缺失或空白图片地址不生成无效图片消息，也不泄露内部异常", async () => {
  requests.length = 0;
  const cases = ["/nourls", "/emptyurls", "/nulljson", "/objectdata"];
  for (const path of cases) {
    const env = createHarness(
      createConfig({ lolicon: { apiUrl: `${baseUrl}${path}` } }),
    );
    const { result } = await env.run("setu");
    await env.app.stop();
    assert.doesNotMatch(result, /<image url="undefined"/, path);
    assert.doesNotMatch(result, /Cannot read properties/, path);
    assert.match(result, /没有找到符合条件的图片|API 返回的图片数据无效/, path);
  }
  assert.equal(requests.length, 4);
});

test("异常超时：上游挂起时按 requestTimeout 快速失败", async () => {
  requests.length = 0;
  const env = createHarness(
    createConfig({
      common: { requestTimeout: 120 },
      lolicon: { apiUrl: `${baseUrl}/hang` },
    }),
  );
  const { result, ms } = await env.run("setu");
  await env.app.stop();
  for (const res of hangingResponses.splice(0)) res.destroy();

  assert.match(result, /请求超时（120ms）/);
  assert.ok(ms >= 80, `耗时过短: ${ms}`);
  assert.ok(ms < 1500, `超时未生效，耗时: ${ms}`);
  assert.equal(requests.length, 1);
});

test("Nekobot 正常响应与超时异常处理", async () => {
  requests.length = 0;
  {
    const env = createHarness(createConfig({ provider: "nekobot" }));
    const { result } = await env.run("setu");
    await env.app.stop();
    assert.equal(result, '<image url="mock://neko"/>');
    assert.equal(requests[0].method, "GET");
    assert.equal(requests[0].search, "?type=neko");
  }
  {
    const env = createHarness(
      createConfig({
        provider: "nekobot",
        nekobot: { apiUrl: `${baseUrl}/neko500` },
      }),
    );
    const { result } = await env.run("setu");
    await env.app.stop();
    assert.match(result, /Internal Server Error/);
  }
  {
    const env = createHarness(
      createConfig({
        provider: "nekobot",
        common: { requestTimeout: 100 },
        nekobot: { apiUrl: `${baseUrl}/neko-hang` },
      }),
    );
    const { result, ms } = await env.run("setu");
    await env.app.stop();
    for (const res of hangingResponses.splice(0)) res.destroy();
    assert.match(result, /请求超时（100ms）/);
    assert.ok(ms < 1500, `Nekobot 超时未生效，耗时: ${ms}`);
  }
});

test("并发性能：12 个真实指令并发访问 100ms 延迟接口全部成功且并行执行", async () => {
  requests.length = 0;
  const env = createHarness(
    createConfig({ lolicon: { apiUrl: `${baseUrl}/slow` } }),
  );
  const started = performance.now();
  const results = await Promise.all(
    Array.from({ length: 12 }, () => env.run("setu")),
  );
  const totalMs = performance.now() - started;
  await env.app.stop();

  assert.equal(results.length, 12);
  assert.ok(results.every((r) => r.result === '<image url="mock://img-1"/>'));
  assert.equal(requests.length, 12);
  assert.ok(totalMs < 700, `并发总耗时异常（串行约 1200ms）: ${totalMs}`);
});
