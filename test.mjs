import test from "node:test";
import assert from "node:assert/strict";
import { onRequest, onProvider, config } from "./index.mjs";

const chat = (extra = {}) => ({ model: "zcode-chat", messages: [{ role: "user", content: "hi" }], ...extra });
// the model as the caller names it: provider id, a slash, the upstream's id
const deveco = (extra = {}) => ({ model: "deveco-code/DeepSeek-V4.1-Flash-1017", messages: [{ role: "user", content: "hi" }], ...extra });
// the model as magpie sends it on a try: the upstream's own id, no provider
const devecoTry = (extra = {}) => ({ model: "DeepSeek-V4.1-Flash-1017", messages: [{ role: "user", content: "hi" }], ...extra });

test("reasoning object becomes reasoning_effort, reasoning is removed", () => {
  const body = chat({ reasoning: { effort: "high" }, tools: [] });
  const out = onRequest(body, {});
  assert.equal(out.reasoning_effort, "high");
  assert.equal("reasoning" in out, false);
  assert.deepEqual(out.tools, []);
});

test("reasoning string is normalized too", () => {
  assert.equal(onRequest(chat({ reasoning: "low" }), {}).reasoning_effort, "low");
});

test("an explicit reasoning_effort wins over reasoning.effort", () => {
  const out = onRequest(chat({ reasoning: { effort: "high" }, reasoning_effort: "minimal" }), {});
  assert.equal(out.reasoning_effort, "minimal");
  assert.equal("reasoning" in out, false);
});

test("reasoningEffort option fills a body that names none", () => {
  const out = onRequest(chat(), { options: { reasoningEffort: "medium" } });
  assert.equal(out.reasoning_effort, "medium");
});

test("nothing is added when the body names no effort anywhere", () => {
  assert.equal("reasoning_effort" in onRequest(chat(), {}), false);
});

test("Responses-style payloads are left untouched", () => {
  const body = { model: "deveco-code", input: [{ role: "user", content: "hi" }], reasoning: { effort: "high" } };
  const out = onRequest(body, {});
  assert.equal(out, body);
  assert.deepEqual(out.reasoning, { effort: "high" });
  assert.equal(out.stream, undefined);
});

test("non-object bodies pass through", () => {
  assert.equal(onRequest(null, {}), null);
  assert.equal(onRequest("x", {}), "x");
  assert.equal(onProvider(undefined, {}), undefined);
});

test("default tier both: the caller is told to read a stream", () => {
  const body = deveco({ stream: false });
  onRequest(body, {});
  assert.equal(body.stream, true);
});

test("a try whose body kept the provider prefix is matched without ctx.provider", () => {
  const body = deveco({ stream: false });
  onProvider(body, {});
  assert.equal(body.stream, true);
});

test("a rewritten try body alone says nothing of the vendor", () => {
  // magpie sends `DeepSeek-V4.1-Flash-1017`, which names no vendor: no match
  const body = devecoTry({ stream: false });
  onProvider(body, {});
  assert.equal(body.stream, false);
});

test("tier upstream: the caller's own body is left alone", () => {
  const body = deveco({ stream: false });
  onRequest(body, { options: { streamTier: "upstream" } });
  assert.equal(body.stream, false);

  const tryBody = devecoTry({ stream: false });
  onProvider(tryBody, { options: { streamTier: "upstream" }, provider: { id: "deveco-code" } });
  assert.equal(tryBody.stream, true);
});

test("tier off: nothing is forced, reasoning still normalized", () => {
  const body = deveco({ stream: false, reasoning: { effort: "high" } });
  onRequest(body, { options: { streamTier: "off" } });
  assert.equal(body.stream, false);
  assert.equal(body.reasoning_effort, "high");

  const tryBody = devecoTry({ stream: false });
  onProvider(tryBody, { options: { streamTier: "off" } });
  assert.equal(tryBody.stream, false);
});

test("other models keep the stream flag the caller chose", () => {
  const off = chat({ stream: false });
  onRequest(off, {});
  onProvider(off, {});
  assert.equal(off.stream, false);

  const on = chat({ stream: true });
  onRequest(on, {});
  assert.equal(on.stream, true);
});

test("sseOnly is matched case-insensitively by substring", () => {
  const body = { model: "Huawei-DevEco-Code-v2", messages: [] };
  assert.equal(onRequest(body, {}).stream, true);
});

test("a try is matched on the provider's own model name", () => {
  // magpie rewrites `deveco-code/X` to `X` on the try, so the body alone
  // says nothing of the vendor; ctx.provider does
  const body = devecoTry({ stream: false });
  onProvider(body, { provider: { id: "deveco-code", name: "DevEco", model: "DeepSeek-V4.1-Flash-1017" } });
  assert.equal(body.stream, true);
});

test("a try matched on ctx.provider.id or .name alone", () => {
  const byId = devecoTry({ stream: false });
  onProvider(byId, { provider: { id: "deveco-code" } });
  assert.equal(byId.stream, true);

  const byName = devecoTry({ stream: false });
  onProvider(byName, { provider: { name: "deveco-code" } });
  assert.equal(byName.stream, true);

  // the pattern is a substring: "Huawei DevEco" has a space, not a hyphen
  const spaced = devecoTry({ stream: false });
  onProvider(spaced, { provider: { name: "Huawei DevEco" }, options: { sseOnly: ["deveco"] } });
  assert.equal(spaced.stream, true);
});

test("a try of another provider keeps its stream flag", () => {
  const body = devecoTry({ stream: false });
  onProvider(body, { provider: { id: "zcode", name: "ZCode", model: "deepseek-chat" } });
  assert.equal(body.stream, false);
});

test("sseOnly can be set to a string or a list", () => {
  assert.deepEqual(config({ options: { sseOnly: " Foo " } }).sseOnly, ["foo"]);
  assert.deepEqual(config({ options: {} }).sseOnly, ["deveco-code"]);
  assert.deepEqual(config(undefined).sseOnly, ["deveco-code"]);
  assert.deepEqual(config({ options: { sseOnly: ["a", "", null, "b"] } }).sseOnly, ["a", "b"]);
});

test("an unknown tier falls back to both", () => {
  assert.equal(config({ options: { streamTier: "nonsense" } }).tier, "both");
  assert.equal(config(undefined).tier, "both");
});

test("onProvider normalizes reasoning for every try", () => {
  const body = devecoTry({ reasoning: { effort: "high" }, stream: false });
  onProvider(body, { provider: { id: "deveco-code" } });
  assert.equal(body.reasoning_effort, "high");
  assert.equal("reasoning" in body, false);
  assert.equal(body.stream, true);
});
