/**
 * magpie-zcode-reasoning-fix — Magpie gateway middleware.
 *
 * Problem: some Chat Completions upstreams (e.g. ZCode) reject a Responses-style
 * `reasoning` object with:
 *
 *   400: 'reasoning' is not accepted on this surface; send 'reasoning_effort' instead
 *
 * This middleware runs before Magpie forwards the request:
 *   - if a Chat Completions body carries `reasoning` (object with `.effort`, or a
 *     plain string), it is flattened into top-level `reasoning_effort` (when not
 *     already set) and the `reasoning` field is removed;
 *   - non-Chat-Completions bodies (no `messages` array, e.g. Responses API
 *     `input` payloads) are left untouched.
 *
 * The hook is intentionally side-effect free: it mutates and returns the same
 * body object Magpie hands in.
 */

function isChatCompletions(body) {
  return !!body && typeof body === "object" && Array.isArray(body.messages);
}

export function onRequest(body) {
  if (!isChatCompletions(body)) return body;

  const reasoning = body.reasoning;
  if (reasoning === undefined || reasoning === null) return body;

  let effort;
  if (typeof reasoning === "string") {
    effort = reasoning;
  } else if (typeof reasoning === "object" && !Array.isArray(reasoning)) {
    effort = reasoning.effort;
  }

  if (typeof effort === "string" && effort && body.reasoning_effort == null) {
    body.reasoning_effort = effort;
  }
  delete body.reasoning;
  return body;
}

export default { onRequest };
