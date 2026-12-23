// src/bridge.ts
var DEFAULT_BASE_URL = "https://api.driftstack.dev";
var ALLOWED_HOST = "api.driftstack.dev";
var MCP_PATH = "/v1/mcp";
var BRIDGE_USER_AGENT = "driftstack-mcp-bridge/0";
var DEFAULT_REQUEST_TIMEOUT_MS = 10 * 60 * 1e3;
var MAX_RESPONSE_BYTES = 16 * 1024 * 1024;
var AUTO_RETRY_MAX_WAIT_SECONDS = 5;
var RETRY_AFTER_JITTER_MS = 100;
var JSONRPC_PARSE_ERROR = -32700;
var JSONRPC_INVALID_REQUEST = -32600;
var JSONRPC_SERVER_ERROR = -32e3;
function retryAfterSeconds(raw, now = Date.now()) {
  if (raw === null) return void 0;
  const v = raw.trim();
  if (/^[0-9]{1,6}$/.test(v)) {
    const n = Number(v);
    return n <= 86400 ? n : void 0;
  }
  if (!/^[A-Za-z]{3}, [0-9]{2} [A-Za-z]{3} [0-9]{4} [0-9]{2}:[0-9]{2}:[0-9]{2} GMT$/.test(v)) {
    return void 0;
  }
  const at = Date.parse(v);
  if (Number.isNaN(at)) return void 0;
  const s = Math.max(0, Math.ceil((at - now) / 1e3));
  return s <= 86400 ? s : void 0;
}
async function capped(res) {
  const declared = Number(res.headers.get("content-length") ?? "");
  if (Number.isFinite(declared) && declared > MAX_RESPONSE_BYTES) return null;
  if (res.body === void 0 || res.body === null) return res.text();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (; ; ) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > MAX_RESPONSE_BYTES) {
      await reader.cancel().catch(() => void 0);
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
}
var BridgeConfigError = class extends Error {
};
function resolveEndpoint(baseUrl) {
  const raw = (baseUrl ?? DEFAULT_BASE_URL).trim();
  let u;
  try {
    u = new URL(raw);
  } catch {
    throw new BridgeConfigError("DRIFTSTACK_BASE_URL is not a URL");
  }
  const local = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  if (local) {
    if (u.protocol !== "http:" && u.protocol !== "https:") {
      throw new BridgeConfigError("DRIFTSTACK_BASE_URL must be http or https");
    }
  } else if (u.protocol !== "https:" || u.hostname !== ALLOWED_HOST || u.port !== "") {
    throw new BridgeConfigError(
      `DRIFTSTACK_BASE_URL must be https://${ALLOWED_HOST} (http is accepted only for localhost)`
    );
  }
  if (u.username !== "" || u.password !== "") {
    throw new BridgeConfigError("DRIFTSTACK_BASE_URL must not carry a user name or password");
  }
  return `${u.origin}${MCP_PATH}`;
}
function rpcError(id, code, message, data) {
  return JSON.stringify({
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code, message, ...data !== void 0 ? { data } : {} }
  });
}
function isRequestId(v) {
  return typeof v === "string" || typeof v === "number";
}
function isRestartingRefusal(r) {
  if (r.status !== 503 || !r.contentType.includes("json")) return false;
  let body;
  try {
    body = JSON.parse(r.text);
  } catch {
    return false;
  }
  if (body === null || typeof body !== "object" || Array.isArray(body)) return false;
  const b = body;
  return b.code === "restarting" && b.retryable === true;
}
function jitterMs(draw) {
  if (!Number.isFinite(draw) || draw < 0) return 0;
  return Math.floor(Math.min(draw, 0.999) * RETRY_AFTER_JITTER_MS);
}
function httpFailureMessage(status, retryAfter) {
  const wait = retryAfter !== void 0 ? `Wait ${String(retryAfter)} second${retryAfter === 1 ? "" : "s"} and try again.` : "Try again shortly.";
  if (status === 429) return `Driftstack asked to slow down (HTTP 429). ${wait}`;
  if (status === 503) return `Driftstack is briefly unavailable (HTTP 503). ${wait}`;
  if (status === 401) return "Driftstack refused the API key (HTTP 401). Check DRIFTSTACK_API_KEY.";
  if (status === 403)
    return "Driftstack refused this call for this API key (HTTP 403). The key may lack the scope the tool needs.";
  if (status === 404)
    return "Driftstack MCP is not available at this address (HTTP 404). Check DRIFTSTACK_BASE_URL.";
  if (status >= 300 && status < 400)
    return `Driftstack answered with a redirect (HTTP ${String(status)}); the bridge does not follow redirects.`;
  return `Driftstack answered HTTP ${String(status)}.`;
}
function createBridge(opts) {
  if (typeof opts.apiKey !== "string" || opts.apiKey.trim() === "") {
    throw new BridgeConfigError("DRIFTSTACK_API_KEY is not set");
  }
  const apiKey = opts.apiKey.trim();
  if ([...apiKey].some((ch) => ch.charCodeAt(0) <= 31 || ch.charCodeAt(0) === 127 || /\s/.test(ch))) {
    throw new BridgeConfigError("DRIFTSTACK_API_KEY has a space or a control character in it");
  }
  const endpoint = resolveEndpoint(opts.baseUrl);
  const doFetch = opts.fetch ?? ((url, init) => fetch(url, init));
  const timeoutMs = opts.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const log = opts.log ?? (() => void 0);
  const sleep = opts.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  const rng = opts.rng ?? Math.random;
  let protocolVersion = null;
  async function post(body) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const res = await doFetch(endpoint, {
        method: "POST",
        headers: {
          authorization: `Bearer ${apiKey}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "user-agent": BRIDGE_USER_AGENT,
          ...protocolVersion !== null ? { "mcp-protocol-version": protocolVersion } : {}
        },
        body,
        redirect: "manual",
        signal: ctl.signal
      });
      const text = await capped(res);
      if (text === null || Buffer.byteLength(text, "utf8") > MAX_RESPONSE_BYTES) {
        ctl.abort();
        return "too-large";
      }
      return {
        status: res.status,
        contentType: res.headers.get("content-type") ?? "",
        text,
        retryAfter: retryAfterSeconds(res.headers.get("retry-after"))
      };
    } catch (err) {
      return ctl.signal.aborted || err?.name === "AbortError" ? "timeout" : "network";
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    async handleLine(line) {
      const trimmed = line.trim();
      if (trimmed === "") return [];
      let msg;
      try {
        msg = JSON.parse(trimmed);
      } catch {
        return [rpcError(null, JSONRPC_PARSE_ERROR, "Parse error")];
      }
      if (Array.isArray(msg)) {
        return [rpcError(null, JSONRPC_INVALID_REQUEST, "Batches are not supported")];
      }
      if (msg === null || typeof msg !== "object") {
        return [rpcError(null, JSONRPC_INVALID_REQUEST, "Invalid request")];
      }
      const m = msg;
      const wantsAnswer = isRequestId(m.id) && typeof m.method === "string";
      const id = isRequestId(m.id) ? m.id : null;
      let r = await post(trimmed);
      if (typeof r === "object" && (r.status === 429 || isRestartingRefusal(r)) && r.retryAfter !== void 0 && r.retryAfter <= AUTO_RETRY_MAX_WAIT_SECONDS) {
        log(`http ${String(r.status)}, waiting ${String(r.retryAfter)}s and sending once more`);
        await sleep(r.retryAfter * 1e3 + jitterMs(rng()));
        r = await post(trimmed);
      }
      if (r === "timeout" || r === "network" || r === "too-large") {
        log(`request failed: ${r}`);
        if (!wantsAnswer) return [];
        return [
          rpcError(
            id,
            JSONRPC_SERVER_ERROR,
            r === "timeout" ? "Driftstack did not answer in time." : r === "too-large" ? "Driftstack answered with more data than the bridge accepts." : "Could not reach Driftstack. Check the network and DRIFTSTACK_BASE_URL."
          )
        ];
      }
      if (r.status === 202 || r.status === 204) return [];
      if (r.status < 200 || r.status >= 300) {
        log(`http ${String(r.status)}`);
        if (!wantsAnswer) return [];
        const passed = r.contentType.includes("json") ? tryRpcMessage(r.text) : null;
        if (passed !== null && "error" in passed) {
          if (passed["id"] !== id) return [JSON.stringify({ ...passed, id })];
          return [JSON.stringify(passed)];
        }
        return [
          rpcError(id, JSONRPC_SERVER_ERROR, httpFailureMessage(r.status, r.retryAfter), {
            status: r.status,
            ...r.retryAfter !== void 0 && (r.status === 429 || r.status === 503) ? { retry_after_seconds: r.retryAfter } : {}
          })
        ];
      }
      const out = [];
      if (r.contentType.includes("text/event-stream")) {
        let answered = false;
        for (const data of sseData(r.text)) {
          const parsed = tryRpcMessage(data);
          if (parsed === null) continue;
          out.push(JSON.stringify(parsed));
          if (parsed["id"] === id && ("result" in parsed || "error" in parsed)) answered = true;
        }
        if (wantsAnswer && !answered) {
          log("event stream ended before the answer");
          out.push(
            rpcError(
              id,
              JSONRPC_SERVER_ERROR,
              "Driftstack ended its answer before it was complete."
            )
          );
        }
      } else {
        const parsed = tryRpcMessage(r.text);
        if (parsed === null) {
          log("answer was not JSON-RPC");
          return wantsAnswer ? [
            rpcError(
              id,
              JSONRPC_SERVER_ERROR,
              "Driftstack answered with something that is not MCP."
            )
          ] : [];
        }
        out.push(JSON.stringify(parsed));
      }
      if (m.method === "initialize") {
        for (const line2 of out) {
          const v = JSON.parse(line2).result?.protocolVersion;
          if (typeof v === "string" && /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/.test(v)) protocolVersion = v;
        }
      }
      return out;
    }
  };
}
function tryRpcMessage(text) {
  try {
    const v = JSON.parse(text);
    return v !== null && typeof v === "object" && !Array.isArray(v) && v["jsonrpc"] === "2.0" ? v : null;
  } catch {
    return null;
  }
}
function sseData(body) {
  const events = [];
  for (const block of body.split(/\r?\n\r?\n/)) {
    const data = block.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
    if (data !== "") events.push(data);
  }
  return events;
}

// src/version.ts
var BRIDGE_VERSION = "0.1.0";
export {
  AUTO_RETRY_MAX_WAIT_SECONDS,
  BRIDGE_USER_AGENT,
  BRIDGE_VERSION,
  BridgeConfigError,
  DEFAULT_BASE_URL,
  DEFAULT_REQUEST_TIMEOUT_MS,
  MAX_RESPONSE_BYTES,
  MCP_PATH,
  createBridge,
  resolveEndpoint,
  retryAfterSeconds
};
