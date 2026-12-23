declare const DEFAULT_BASE_URL = "https://api.driftstack.dev";
declare const MCP_PATH = "/v1/mcp";
declare const BRIDGE_USER_AGENT = "driftstack-mcp-bridge/0";
/** One request may take this long (a `run_steps` turn is the slow one). */
declare const DEFAULT_REQUEST_TIMEOUT_MS: number;
/** A larger answer is refused: read no further than this, and not at all when its length says so. */
declare const MAX_RESPONSE_BYTES: number;
/**
 * An HTTP 429, or the API's own 503 `restarting` (see {@link isRestartingRefusal}), asking for at
 * most this many seconds is waited out and sent ONCE more by the bridge itself, one resend in all.
 * Both are answered before the message is read, so the resend cannot run a tool twice. A longer
 * wait, a second refusal or any other 503 goes back to the client with the wait in its words and
 * in `data.retry_after_seconds`. The wait gets up to
 * {@link RETRY_AFTER_JITTER_MS} on top, never less than asked, so bridges that got the same
 * answer do not all send again in the same millisecond (the SDKs add the same window).
 */
declare const AUTO_RETRY_MAX_WAIT_SECONDS = 5;
/** Retry-After as whole seconds from now: delta-seconds or an HTTP-date; else undefined. */
declare function retryAfterSeconds(raw: string | null, now?: number): number | undefined;
type FetchLike = (url: string, init: {
    method: string;
    headers: Record<string, string>;
    body: string;
    redirect: 'manual';
    signal: AbortSignal;
}) => Promise<{
    status: number;
    headers: {
        get(name: string): string | null;
    };
    /** The body as it arrives; when present it is read only up to MAX_RESPONSE_BYTES. */
    body?: ReadableStream<Uint8Array> | null;
    text(): Promise<string>;
}>;
interface BridgeOptions {
    /** The API key. Required; never printed. */
    apiKey: string;
    /** The API origin. Default {@link DEFAULT_BASE_URL}. */
    baseUrl?: string;
    fetch?: FetchLike;
    timeoutMs?: number;
    /** Where a diagnostic line goes (stderr in the CLI). It is never given the key or a message body. */
    log?: (line: string) => void;
    /** Waits before the one automatic 429 resend (tests pass a fake). */
    sleep?: (ms: number) => Promise<void>;
    /** Random source in [0, 1) for the resend's jitter; default Math.random (tests pass a fixed one). */
    rng?: () => number;
}
declare class BridgeConfigError extends Error {
}
/** The origin the bridge will talk to: https://api.driftstack.dev only, or http on a local address (for development). */
declare function resolveEndpoint(baseUrl: string | undefined): string;
interface Bridge {
    /** One inbound line -> the lines to write back (zero for a notification). Never rejects. */
    handleLine(line: string): Promise<string[]>;
}
declare function createBridge(opts: BridgeOptions): Bridge;

/** This package's version (kept equal to package.json by a test). */
declare const BRIDGE_VERSION = "0.1.0";

export { AUTO_RETRY_MAX_WAIT_SECONDS, BRIDGE_USER_AGENT, BRIDGE_VERSION, type Bridge, BridgeConfigError, type BridgeOptions, DEFAULT_BASE_URL, DEFAULT_REQUEST_TIMEOUT_MS, type FetchLike, MAX_RESPONSE_BYTES, MCP_PATH, createBridge, resolveEndpoint, retryAfterSeconds };
