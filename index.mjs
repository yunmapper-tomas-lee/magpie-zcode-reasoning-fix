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
 *   For a model matching `sseOnly`, the request is given `stream: true`.
 *   Where it is set decides what the caller sees:
 *
 *   - onRequest — the agent's body, so the caller is told to read a stream.
 *     Default, because magpie aggregates an SSE reply into one JSON body only
 *     for the Responses API: a Chat Completions caller that asked for one
 *     body would otherwise be handed `text/event-stream` while magpie itself
 *     still treats the turn as non-streamed.
 *   - onProvider — each try's own body, just before it goes upstream. The
 *     caller's reply shape is untouched; right only where the reply is
 *     gathered anyway (magpie's `gathers`, Responses protocol) or the
 *     upstream is not the one the caller talks to.
 *
 *   `both` sets it in both places, `off` in neither (tier 1 only).
 *
 *   A middleware cannot aggregate an SSE reply itself: `onEvent` replaces or
 *   drops single events while the reply still streams, and `onResponse` is
 *   only called for a reply that is already one JSON body.
 *
 * Options (magpie plugin options <name> '<json>'):
 *   sseOnly         string[] | string  model patterns, case-insensitive
 *                                      substring match; default ["deveco-code"]
 *   streamTier      "both" | "upstream" | "off"   default "both"
 *   reasoningEffort string             effort to set when the body has none
 *
 * Hooks are side-effect free in spirit: they mutate and return the body
 * object Magpie hands in, and never touch another field.
 */

const DEFAULT_SSE_ONLY = ["deveco-code"];
const DEFAULT_TIER = "both";
const TIERS = ["both", "upstream", "off"];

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

/**
 * names are every model string this body could be known by: the body's own
 * `model`, and on a try the provider's, which magpie has usually rewritten
 * to the upstream's own id by the time `onProvider` runs (`deveco-code/…`
 * becomes `DeepSeek-V4.1-Flash-1017`).
 */
function names(body, ctx) {
  const out = [];
  if (typeof body.model === "string") out.push(body.model);
  const p = ctx && ctx.provider;
  if (p && typeof p === "object") {
    for (const k of ["model", "id", "name"]) {
      if (typeof p[k] === "string") out.push(p[k]);
    }
  }
  return out.map((s) => s.toLowerCase());
}

/** sseOnlyHit is whether any name of this request matches the list. */
function sseOnlyHit(body, ctx, sseOnly) {
  const all = names(body, ctx);
  return all.some((m) => m && sseOnly.some((p) => m.includes(p)));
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
 * streamFirst makes the body ask for a stream when this request is for an
 * SSE-only model. `downstream` is whether this body is the caller's own
 * (onRequest) rather than one try's (onProvider).
 */
function streamFirst(body, ctx, cfg, downstream) {
  const want = downstream ? cfg.tier === "both" : cfg.tier !== "off";
  if (!want) return body;
  if (!sseOnlyHit(body, ctx, cfg.sseOnly)) return body;
  body.stream = true;
  return body;
}

/** onRequest sees the agent's body, before a provider is picked. */
export function onRequest(body, ctx) {
  if (!isChatCompletions(body)) return body;
  const cfg = config(ctx);
  normalizeReasoning(body, cfg.effort);
  return streamFirst(body, ctx, cfg, true);
}

/** onProvider sees each try's body, just before it goes upstream. */
export function onProvider(body, ctx) {
  if (!isChatCompletions(body)) return body;
  const cfg = config(ctx);
  normalizeReasoning(body, cfg.effort);
  return streamFirst(body, ctx, cfg, false);
}

export default { onRequest, onProvider };
