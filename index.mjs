/**
 * magpie-zcode-reasoning-fix — Magpie gateway middleware.
 *
 * Two tiers, both applied on Chat Completions bodies (those with a `messages`
 * array). Responses-style payloads (`input`) are passed through untouched.
 *
 * Tier 1 — reasoning normalization (always on)
 *   Some Chat Completions upstreams (ZCode and friends) reject a
 *   Responses-style `reasoning` object:
 *
 *     400: 'reasoning' is not accepted on this surface; send
 *          'reasoning_effort' instead
 *
 *   `reasoning` (an object with `.effort`, or a plain string) is flattened
 *   into a top-level `reasoning_effort` when that isn't set yet, and the
 *   `reasoning` field is removed.
 *
 * Tier 2 — stream-first for SSE-only upstreams (Huawei DevEco and friends)
 *   An upstream that answers only with SSE tells a non-streaming caller:
 *
 *     406: Accept application/json is not supported
 *
 *   For a model matching `sseOnly`, the upstream request is given
 *   `stream: true`. Two placements, because they mean different things:
 *
 *   - onProvider — every try's own body, just before it is sent upstream.
 *     The caller's own reply shape is untouched, so a caller that asked for
 *     one JSON body still gets one: magpie assembles it (as it does for its
 *     other SSE-only accounts). This is the tier's default.
 *   - onRequest — the agent's body, so the caller is told to read a stream.
 *     Use it only for clients that follow the stream themselves; a client
 *     that asked for one JSON body then receives `text/event-stream`.
 *
 *   A middleware cannot re-frame a reply itself: `onEvent` replaces or drops
 *   single SSE events while the reply still streams, and `onResponse` is only
 *   called for a reply that is already one JSON body. Hence "upstream": the
 *   aggregation stays magpie's job.
 *
 * Options (magpie plugin options <name> '<json>'):
 *   sseOnly        string[] | string   model patterns, case-insensitive
 *                                      substring match; default ["deveco-code"]
 *   streamTier     "upstream" | "both" | "off"   default "upstream"
 *   reasoningEffort string             effort to set when the body has none
 *
 * Hooks are side-effect free in spirit: they mutate and return the body
 * object Magpie hands in, and never touch another field.
 */

const DEFAULT_SSE_ONLY = ["deveco-code"];
const DEFAULT_TIER = "upstream";
const TIERS = ["upstream", "both", "off"];

function isChatCompletions(body) {
  return !!body && typeof body === "object" && Array.isArray(body.messages);
}

/** config is the middleware's options with the defaults filled in. */
export function config(ctx) {
  const o = (ctx && ctx.options) || {};
  const raw = o.sseOnly ?? o.sse_only ?? o.models ?? DEFAULT_SSE_ONLY;
  const sseOnly = (Array.isArray(raw) ? raw : [raw])
    .filter((p) => typeof p === "string" && p.trim())
    .map((p) => p.trim().toLowerCase());
  const asked = String(o.streamTier ?? o.tier ?? DEFAULT_TIER).toLowerCase();
  const tier = TIERS.includes(asked) ? asked : DEFAULT_TIER;
  const effort =
    typeof o.reasoningEffort === "string" && o.reasoningEffort ? o.reasoningEffort : null;
  return { sseOnly, tier, effort };
}

/** sseOnlyModel is the first pattern the body's model matches, or "". */
function sseOnlyModel(body, sseOnly) {
  const model = typeof body.model === "string" ? body.model.toLowerCase() : "";
  if (!model) return "";
  return sseOnly.find((p) => model.includes(p)) || "";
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

/**
 * streamFirst makes the body ask for a stream when its model is SSE-only.
 * `downstream` is whether this body is the caller's own (onRequest) rather
 * than one try's (onProvider).
 */
function streamFirst(body, cfg, downstream) {
  if (cfg.tier === "off") return body;
  if (cfg.tier === "upstream" && downstream) return body;
  if (!sseOnlyModel(body, cfg.sseOnly)) return body;
  body.stream = true;
  return body;
}

/** onRequest sees the agent's body, before a provider is picked. */
export function onRequest(body, ctx) {
  if (!isChatCompletions(body)) return body;
  const cfg = config(ctx);
  normalizeReasoning(body, cfg.effort);
  return streamFirst(body, cfg, true);
}

/** onProvider sees each try's body, just before it goes upstream. */
export function onProvider(body, ctx) {
  if (!isChatCompletions(body)) return body;
  const cfg = config(ctx);
  normalizeReasoning(body, cfg.effort);
  return streamFirst(body, cfg, false);
}

export default { onRequest, onProvider };
