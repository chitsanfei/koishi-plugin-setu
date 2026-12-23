const test = require("node:test");
const assert = require("node:assert/strict");
const { apply } = require("../lib/index.js");
const { LoliconProvider } = require("../lib/services/providers/lolicon.js");

const MOCK_URLS = {
  original: "mock://original",
  regular: "mock://regular",
  small: "mock://small",
  thumb: "mock://thumb",
  mini: "mock://mini",
};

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

function setup(config, response) {
  const optionDefs = {};
  let action;
  const httpCalls = [];
  const sent = [];
  const defaultResponse = {
    data: [{ pid: 42, urls: MOCK_URLS }],
  };

  const ctx = {
    logger: () => ({ warn() {}, info() {}, error() {} }),
    i18n: { define() {} },
    command() {
      return {
        option(name, syntax, definition = {}) {
          optionDefs[name] = { syntax, ...definition };
          return this;
        },
        action(handler) {
          action = handler;
          return this;
        },
      };
    },
    http: {
      async post(url, data) {
        httpCalls.push({ method: "POST", url, data });
        return response || defaultResponse;
      },
      async get(url) {
        httpCalls.push({ method: "GET", url });
        return response || defaultResponse;
      },
    },
  };

  apply(ctx, config);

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

  function defaultOptions(overrides = {}) {
    const options = {};
    for (const [name, definition] of Object.entries(optionDefs)) {
      if ("fallback" in definition) options[name] = definition.fallback;
    }
    return { ...options, ...overrides };
  }

  return {
    action,
    optionDefs,
    httpCalls,
    sent,
    session,
    defaultOptions,
  };
}

test("开启 allowR18 后，未传入 -r 仍默认请求普通内容", async () => {
  const config = createConfig({ lolicon: { allowR18: true } });
  const env = setup(config);

  assert.equal(env.optionDefs.r18.fallback, false);

  const result = await env.action({
    session: env.session,
    options: env.defaultOptions(),
  });

  assert.equal(env.httpCalls.length, 1);
  assert.equal(env.httpCalls[0].data.r18, 0);
  assert.equal(result, '<image url="mock://regular"/>');
});

test("开启 allowR18 后，显式传入 -r 才请求 R18 内容", async () => {
  const config = createConfig({ lolicon: { allowR18: true } });
  const env = setup(config);

  const result = await env.action({
    session: env.session,
    options: env.defaultOptions({ r18: true }),
  });

  assert.equal(env.httpCalls.length, 1);
  assert.equal(env.httpCalls[0].data.r18, 1);
  assert.equal(result, '<image url="mock://regular"/>');
});

test("关闭 allowR18 时，显式传入 -r 会被拒绝且不发起请求", async () => {
  const config = createConfig({ lolicon: { allowR18: false } });
  const env = setup(config);

  const result = await env.action({
    session: env.session,
    options: env.defaultOptions({ r18: true }),
  });

  assert.equal(env.httpCalls.length, 0);
  assert.match(result, /未开启 R18 内容功能/);
});

test("Nekobot 显式传入 -r 仍按不支持参数拒绝", async () => {
  const config = createConfig({ provider: "nekobot" });
  const env = setup(config);

  const result = await env.action({
    session: env.session,
    options: env.defaultOptions({ r18: true }),
  });

  assert.equal(env.httpCalls.length, 0);
  assert.match(result, /-r\/--r18/);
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
