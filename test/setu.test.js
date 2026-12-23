const test = require("node:test");
const assert = require("node:assert/strict");
const { App, h } = require("koishi");
const { apply, name, Config } = require("../lib/index.js");
const { LoliconProvider } = require("../lib/services/providers/lolicon.js");

const MOCK_URLS = {
  original: "https://mock.invalid/original.png",
  regular: "https://mock.invalid/regular.png",
  small: "https://mock.invalid/small.png",
  thumb: "https://mock.invalid/thumb.png",
  mini: "https://mock.invalid/mini.png",
};

const render = (fragment) => h.normalize(fragment).join("");

function createConfig(overrides = {}) {
  const base = {
    provider: "lolicon",
    common: { maxUsage: 10 },
    lolicon: {
      allowR18: false,
      apiUrl: "https://mock.invalid/setu/v2",
      defaultPicSize: "regular",
    },
    custom: { apiUrl: "" },
    nekobot: {
      apiUrl: "https://mock.invalid/image",
      defaultTag: "neko",
      notice: "",
    },
    behavior: { useFigure: false, replyNumber: 1 },
    humor: { longPicWarning: false, longPicAddress: "" },
  };

  return {
    ...base,
    ...overrides,
    lolicon: { ...base.lolicon, ...(overrides.lolicon || {}) },
    nekobot: { ...base.nekobot, ...(overrides.nekobot || {}) },
    behavior: { ...base.behavior, ...(overrides.behavior || {}) },
    humor: { ...base.humor, ...(overrides.humor || {}) },
  };
}

function createHarness(config) {
  const app = new App();
  const calls = [];
  const sent = [];
  const defaultResponse = {
    data: [{ pid: 42, urls: MOCK_URLS }],
  };

  app.http = {
    async post(url, data) {
      calls.push({ method: "POST", url, data });
      return defaultResponse;
    },
    async get(url) {
      calls.push({ method: "GET", url });
      return { success: true, message: "mock://neko" };
    },
  };

  app.plugin({ name, apply, Config }, config);
  const command = app.$commander.get("setu");
  assert.ok(command, "setu 指令应已注册");

  const session = {
    userId: "tester",
    username: "tester",
    author: { nickname: "Tester" },
    text(template, params = []) {
      return params.length ? `${template}(${params.join(",")})` : template;
    },
    async send(message) {
      sent.push(message);
    },
  };

  async function run(input) {
    const parsed = command.parse(input);
    parsed.session = session;
    const result = parsed.error ? parsed.error : await command.execute(parsed);
    return { parsed, result };
  }

  return { app, calls, sent, command, session, run };
}

test("真实 Koishi 解析器：allowR18=true 时 setu -r 0 明确关闭，不请求 R18", async () => {
  const env = createHarness(createConfig({ lolicon: { allowR18: true } }));

  const { parsed, result } = await env.run("setu -r 0");

  assert.equal(parsed.error, "");
  assert.equal(parsed.options.r18, "0");
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].data.r18, 0);
  assert.equal(
    render(result),
    '<image url="https://mock.invalid/regular.png"/>',
  );
  env.app.stop();
});

test("真实 Koishi 解析器：未传入 -r 时默认请求普通内容", async () => {
  const env = createHarness(createConfig({ lolicon: { allowR18: true } }));

  const { parsed, result } = await env.run("setu");

  assert.equal(parsed.error, "");
  assert.equal(parsed.options.r18, undefined);
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].data.r18, 0);
  assert.equal(
    render(result),
    '<image url="https://mock.invalid/regular.png"/>',
  );
  env.app.stop();
});

test("真实 Koishi 解析器：allowR18=true 时 setu -r 1 才请求 R18", async () => {
  const env = createHarness(createConfig({ lolicon: { allowR18: true } }));

  const { parsed, result } = await env.run("setu -r 1");

  assert.equal(parsed.error, "");
  assert.equal(parsed.options.r18, "1");
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].data.r18, 1);
  assert.equal(
    render(result),
    '<image url="https://mock.invalid/regular.png"/>',
  );
  env.app.stop();
});

test("真实 Koishi 解析器：allowR18=false 时 setu -r 1 被拒绝且不发请求", async () => {
  const env = createHarness(createConfig({ lolicon: { allowR18: false } }));

  const { result } = await env.run("setu -r 1");

  assert.equal(env.calls.length, 0);
  assert.match(result, /未开启 R18 内容功能/);
  env.app.stop();
});

test("真实 Koishi 解析器：allowR18=false 时 setu -r 0 仍可正常获取普通内容", async () => {
  const env = createHarness(createConfig({ lolicon: { allowR18: false } }));

  const { parsed, result } = await env.run("setu -r 0");

  assert.equal(parsed.options.r18, "0");
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].data.r18, 0);
  assert.equal(
    render(result),
    '<image url="https://mock.invalid/regular.png"/>',
  );
  env.app.stop();
});

test("真实 Koishi 解析器：缺值或非法 -r 参数安全拒绝且不发请求", async () => {
  const env = createHarness(createConfig({ lolicon: { allowR18: true } }));
  const invalidInputs = [
    "setu -r",
    "setu -r maybe",
    "setu -r 2",
    "setu -r0",
    "setu -r true",
    "setu -r false",
  ];

  for (const input of invalidInputs) {
    const { result } = await env.run(input);
    assert.match(result, /仅支持 0（关闭）或 1（开启）/, input);
  }

  assert.equal(env.calls.length, 0);
  env.app.stop();
});

test("真实 Koishi 解析器：--no-r18 明确关闭，不请求 R18", async () => {
  const env = createHarness(createConfig({ lolicon: { allowR18: true } }));

  const { parsed, result } = await env.run("setu --no-r18");

  assert.equal(parsed.options.r18, false);
  assert.equal(env.calls.length, 1);
  assert.equal(env.calls[0].data.r18, 0);
  assert.equal(
    render(result),
    '<image url="https://mock.invalid/regular.png"/>',
  );
  env.app.stop();
});

test("真实 Koishi 解析器：Nekobot 显式传入 -r 仍按不支持参数拒绝", async () => {
  const env = createHarness(createConfig({ provider: "nekobot" }));

  const { result } = await env.run("setu -r 0");

  assert.equal(env.calls.length, 0);
  assert.match(result, /-r\/--r18/);
  env.app.stop();
});

test("LoliconProvider 在未允许 R18 时保持边界校验", async () => {
  let called = false;
  const provider = new LoliconProvider("https://mock.invalid/setu/v2", false, {
    http: {
      async post() {
        called = true;
        return { data: [] };
      },
    },
  });

  const result = await provider.getSetu({ r18: 1 });

  assert.equal(called, false);
  assert.equal(result.data.length, 0);
  assert.match(result.error, /未开启 R18 内容功能/);
});
