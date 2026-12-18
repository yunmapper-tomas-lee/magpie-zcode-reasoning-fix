import test from "node:test";
import assert from "node:assert/strict";
import { onRequest, onProvider, config } from "./index.mjs";

const chat = (extra = {}) => ({ model: "zcode-chat", messages: [{ role: "user", content: "hi" }], ...extra });
const deveco = (extra = {}) => ({ model: "deveco-code/DeepSeek-V4.1-Flash-1017", messages: [{ role: "user", content: "hi" }], ...extra });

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

test("onProvider normalizes reasoning for every try", () => {
  const body = deveco({ reasoning: { effort: "high" }, stream: false });
  onProvider(body, { provider: { id: "deveco-code" } });
  assert.equal(body.reasoning_effort, "high");
  assert.equal("reasoning" in body, false);
});

test("stream is never touched, whatever the tier option says", () => {
  for (const tier of [undefined, "both", "upstream", "off", "nonsense"]) {
    const off = deveco({ stream: false });
    onRequest(off, { options: { streamTier: tier } });
    onProvider(off, { options: { streamTier: tier }, provider: { id: "deveco-code" } });
    assert.equal(off.stream, false, `streamTier=${tier} must not force stream`);

    const on = deveco({ stream: true });
    onRequest(on, { options: { streamTier: tier } });
    assert.equal(on.stream, true, `streamTier=${tier} must not clear stream`);

    const none = deveco();
    onRequest(none, { options: { streamTier: tier } });
    assert.equal("stream" in none, false, `streamTier=${tier} must not add stream`);
  }
});

test("config ignores the dropped tier option and keeps reasoningEffort", () => {
  assert.deepEqual(config({ options: { streamTier: "both", sseOnly: ["x"] } }), { effort: null });
  assert.deepEqual(config({ options: { reasoningEffort: "high" } }), { effort: "high" });
  assert.deepEqual(config(undefined), { effort: null });
});
