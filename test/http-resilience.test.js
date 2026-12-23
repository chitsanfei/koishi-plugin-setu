const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { App, HTTP, h } = require("koishi");
const { apply, name, Config } = require("../lib/index.js");

const items = (n = 1) =>
  Array.from({ length: n }, (_, i) => ({
    pid: i + 1,
    urls: {
      regular: `https://mock.invalid/img-${i + 1}.png`,
      small: `https://mock.invalid/img-${i + 1}-s.png`,
    },
  }));

const render = (fragment) => h.normalize(fragment).join("");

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
  "/inject-url": (req, res) =>
    sendJson(res, {
      error: "",
      data: [
        {
          pid: 1,
          urls: {
            regular:
              'https://mock.invalid/a.png"/><image url="https://evil.invalid/x.png',
          },
        },
      ],
    }),
  "/multi-valid": (req, res) => sendJson(res, { error: "", data: items(3) }),
  "/r18-only": (req, res) =>
    sendJson(res, {
      error: "",
      data: [
        {
          pid: 9,
          r18: true,
          urls: { regular: "https://mock.invalid/r18.png" },
        },
      ],
    }),
  "/r18-mixed": (req, res) =>
    sendJson(res, {
      error: "",
      data: [
        items(1)[0],
        {
          pid: 9,
          r18: true,
          urls: { regular: "https://mock.invalid/r18.png" },
        },
      ],
    }),
  "/neko": (req, res) =>
    sendJson(res, {
      success: true,
      message: "https://mock.invalid/neko.png",
    }),
  "/neko-string-false": (req, res) =>
    sendJson(res, {
      success: "false",
      message: "https://mock.invalid/neko.png",
    }),
  "/neko-null": (req, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end("null");
  },
  "/neko-message-null": (req, res) =>
    sendJson(res, { success: true, message: null }),
  "/neko-bad-url": (req, res) =>
    sendJson(res, { success: true, message: "javascript:alert(1)" }),
  "/neko500": (req, res) => {
    res.writeHead(500, { "Content-Type": "text/plain" });
    res.end("boom");
  },
  "/neko-hang": (req, res) => hangingResponses.push(res),
};

const badImageUrls = {
  "/url-javascript": "javascript:alert(1)",
  "/url-data": "data:image/png;base64,AAAA",
  "/url-file": "file:///etc/passwd",
  "/url-protocol-relative": "//evil.invalid/x.png",
  "/url-not-a-url": "not a url",
  "/url-mock-scheme": "mock://img-1",
};
for (const [path, url] of Object.entries(badImageUrls)) {
  routes[path] = (req, res) =>
    sendJson(res, { error: "", data: [{ pid: 1, urls: { regular: url } }] });
}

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

  assert.equal(render(result), '<image url="https://mock.invalid/img-1.png"/>');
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
    assert.equal(
      render(result),
      '<image url="https://mock.invalid/neko.png"/>',
    );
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
  assert.ok(
    results.every(
      (r) =>
        render(r.result) === '<image url="https://mock.invalid/img-1.png"/>',
    ),
  );
  assert.equal(requests.length, 12);
  assert.ok(totalMs < 700, `并发总耗时异常（串行约 1200ms）: ${totalMs}`);
});

test("恶意图片地址不会注入额外消息元素，输出单个结构化 image 元素", async () => {
  requests.length = 0;
  const env = createHarness(
    createConfig({ lolicon: { apiUrl: `${baseUrl}/inject-url` } }),
  );
  const { result } = await env.run("setu");
  await env.app.stop();

  const elements = h.normalize(result);
  assert.equal(elements.length, 1);
  assert.equal(elements[0].type, "image");
  const serialized = elements.join("");
  assert.equal((serialized.match(/<image/g) || []).length, 1);
  assert.ok(!serialized.includes('"/><image'));
  const safeUrl = elements[0].attrs.url;
  assert.ok(!safeUrl.includes('"'));
  assert.equal(new URL(safeUrl).protocol, "https:");
  assert.equal(new URL(safeUrl).hostname, "mock.invalid");
});

test("多张合法图片输出对应数量的结构化 image 元素", async () => {
  requests.length = 0;
  const env = createHarness(
    createConfig({
      lolicon: { apiUrl: `${baseUrl}/multi-valid` },
    }),
  );
  const { result } = await env.run("setu");
  await env.app.stop();

  const elements = h.normalize(result);
  assert.equal(elements.length, 3);
  assert.ok(elements.every((el) => el.type === "image"));
  assert.equal(
    render(result),
    '<image url="https://mock.invalid/img-1.png"/><image url="https://mock.invalid/img-2.png"/><image url="https://mock.invalid/img-3.png"/>',
  );
});

test("非 HTTP(S) 或非法图片地址被拒绝，不输出图片元素", async () => {
  requests.length = 0;
  const paths = Object.keys(badImageUrls);
  for (const path of paths) {
    const env = createHarness(
      createConfig({ lolicon: { apiUrl: `${baseUrl}${path}` } }),
    );
    const { result } = await env.run("setu");
    await env.app.stop();
    assert.equal(typeof result, "string", path);
    assert.doesNotMatch(result, /<image/, path);
    assert.doesNotMatch(result, /Cannot read properties/, path);
    assert.match(result, /没有找到符合条件的图片|API 返回的图片数据无效/, path);
  }
  assert.equal(requests.length, paths.length);
});

test("r18=0 时 API 误返回 r18=true 数据被拒绝，不输出图片", async () => {
  requests.length = 0;
  {
    const env = createHarness(
      createConfig({
        lolicon: { allowR18: true, apiUrl: `${baseUrl}/r18-only` },
      }),
    );
    const { result } = await env.run("setu");
    await env.app.stop();
    assert.equal(typeof result, "string");
    assert.match(result, /未授权的 R18 内容/);
    assert.doesNotMatch(result, /<image|r18\.png/);
  }
  {
    const env = createHarness(
      createConfig({
        lolicon: { allowR18: true, apiUrl: `${baseUrl}/r18-mixed` },
      }),
    );
    const { result } = await env.run("setu -r 0");
    await env.app.stop();
    assert.equal(
      render(result),
      '<image url="https://mock.invalid/img-1.png"/>',
    );
    assert.doesNotMatch(render(result), /r18\.png/);
  }
  {
    const env = createHarness(
      createConfig({
        lolicon: { allowR18: false, apiUrl: `${baseUrl}/r18-only` },
      }),
    );
    const { result } = await env.run("setu -r 0");
    await env.app.stop();
    assert.equal(typeof result, "string");
    assert.match(result, /未授权的 R18 内容/);
    assert.doesNotMatch(result, /<image|r18\.png/);
  }
  {
    const env = createHarness(
      createConfig({
        lolicon: { allowR18: true, apiUrl: `${baseUrl}/r18-only` },
      }),
    );
    const { result } = await env.run("setu -r 1");
    await env.app.stop();
    assert.equal(render(result), '<image url="https://mock.invalid/r18.png"/>');
  }
});

test("Nekobot success 为字符串 false 时不得视为成功", async () => {
  requests.length = 0;
  const env = createHarness(
    createConfig({
      provider: "nekobot",
      nekobot: { apiUrl: `${baseUrl}/neko-string-false` },
    }),
  );
  const { result } = await env.run("setu");
  await env.app.stop();

  assert.equal(typeof result, "string");
  assert.match(result, /API 返回数据异常/);
  assert.doesNotMatch(result, /<image|neko\.png/);
  assert.equal(requests.length, 1);
});

test("Nekobot 返回 null、message 为空或非法地址时不泄露 JS 异常", async () => {
  requests.length = 0;
  const cases = [
    ["/neko-null", /API 返回数据异常/],
    ["/neko-message-null", /API 返回数据异常/],
    ["/neko-bad-url", /图片地址无效/],
  ];
  for (const [path, expected] of cases) {
    const env = createHarness(
      createConfig({
        provider: "nekobot",
        nekobot: { apiUrl: `${baseUrl}${path}` },
      }),
    );
    const { result } = await env.run("setu");
    await env.app.stop();
    assert.equal(typeof result, "string", path);
    assert.match(result, expected, path);
    assert.doesNotMatch(
      result,
      /<image|Cannot read properties|TypeError/,
      path,
    );
  }
  assert.equal(requests.length, cases.length);
});
