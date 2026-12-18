import test from "node:test";
import assert from "node:assert/strict";
import { onRequest, onProvider, config } from "./index.mjs";

const chat = (extra = {}) => ({ model: "zcode-chat", messages: [{ role: "user", content: "hi" }], ...extra });
const deveco = (extra = {}) => ({ model: "deveco-code-1.5", messages: [{ role: "user", content: "hi" }], ...extra });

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
});

test("onProvider forces stream for an SSE-only model, onRequest does not", () => {
  const downstream = deveco();
  onRequest(downstream, {});
  assert.equal(downstream.stream, undefined, "the caller's reply shape is untouched");

  const tryBody = deveco();
  onProvider(tryBody, {});
  assert.equal(tryBody.stream, true);
});

test("onProvider leaves other models' stream flag alone", () => {
  const off = chat({ stream: false });
  onProvider(off, {});
  assert.equal(off.stream, false);

  const on = chat({ stream: true });
  onProvider(on, {});
  assert.equal(on.stream, true);
});

test("tier both also tells the caller to read a stream", () => {
  const body = deveco({ stream: false });
  onRequest(body, { options: { streamTier: "both" } });
  assert.equal(body.stream, true);
});

test("tier off forces nothing", () => {
  const body = deveco({ stream: false });
  assert.equal(onRequest(body, { options: { streamTier: "off" } }).stream, false);
  assert.equal(onProvider(deveco({ stream: false }), { options: { streamTier: "off" } }).stream, false);
});

test("sseOnly is matched case-insensitively by substring", () => {
  const body = { model: "Huawei-DevEco-Code-v2", messages: [] };
  assert.equal(onProvider(body, {}).stream, true);
});

test("sseOnly can be set to a string or a list", () => {
  assert.deepEqual(config({ options: { sseOnly: " Foo " } }).sseOnly, ["foo"]);
  assert.deepEqual(config({ options: {} }).sseOnly, ["deveco-code"]);
  assert.deepEqual(config(undefined).sseOnly, ["deveco-code"]);
});

test("an unknown tier falls back to upstream", () => {
  assert.equal(config({ options: { streamTier: "nonsense" } }).tier, "upstream");
});

test("onProvider normalizes reasoning for every try", () => {
  const body = deveco({ reasoning: { effort: "high" }, stream: false });
  onProvider(body, {});
  assert.equal(body.reasoning_effort, "high");
  assert.equal("reasoning" in body, false);
  assert.equal(body.stream, true);
});
