/**
 * magpie-zcode-reasoning-fix — Magpie gateway middleware.
 *
 * One job: flatten a Responses-style `reasoning` object into the
 * Chat Completions `reasoning_effort` field that upstreams like ZCode accept.
 *
 *     400: 'reasoning' is not accepted on this surface; send
 *          'reasoning_effort' instead
 *
 * `reasoning` (an object with `.effort`, or a plain string) is flattened into
 * a top-level `reasoning_effort` when that isn't set yet, and the `reasoning`
 * field is removed. Applied on Chat Completions bodies (those with a
 * `messages` array); Responses-style payloads (`input`) pass through untouched.
 *
 * This middleware deliberately does NOT touch `stream`.
 *
 * Forcing `stream: true` here used to be how an SSE-only upstream's 406 was
 * avoided:
 *
 *     406: Accept application/json is not supported
 *
 * but that bypassed the provider plugin's own non-streaming path (DevEco's
 * `/no-stream/chat/completions`), so a caller asking for one JSON body got
 * `text/event-stream` instead. The right fix is in the provider's fetch layer:
 * try `/no-stream` first and, when the upstream refuses it (406) or answers
 * with SSE anyway, retry as a stream and aggregate it back into one JSON body.
 * See magpie-deveco-nostream-fix.
 *
 * Options (magpie plugin options <name> '<json>'):
 *   reasoningEffort string   effort to set when the body names none
 *
 * Hooks are side-effect free in spirit: they mutate and return the body
 * object Magpie hands in, and never touch another field.
 */

function isChatCompletions(body) {
  return !!body && typeof body === "object" && Array.isArray(body.messages);
}

/** config is the middleware's options with the defaults filled in. */
export function config(ctx) {
  const o = (ctx && ctx.options) || {};
  const effort =
    typeof o.reasoningEffort === "string" && o.reasoningEffort ? o.reasoningEffort : null;
  return { effort };
}

/** normalizeReasoning flattens `reasoning` into `reasoning_effort`. */
function normalizeReasoning(body, fallback) {
  const reasoning = body.reasoning;
  if (reasoning !== undefined && reasoning !== null) {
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
  }
  if (fallback && body.reasoning_effort == null) body.reasoning_effort = fallback;
  return body;
}

/** onRequest sees the agent's body, before a provider is picked. */
export function onRequest(body, ctx) {
  if (!isChatCompletions(body)) return body;
  return normalizeReasoning(body, config(ctx).effort);
}

/** onProvider sees each try's body, just before it goes upstream. */
export function onProvider(body, ctx) {
  if (!isChatCompletions(body)) return body;
  return normalizeReasoning(body, config(ctx).effort);
}

export default { onRequest, onProvider };
