# Changelog

## Unreleased

- The remote endpoint now answers `initialize` with `resources` and `prompts` capabilities as well as `tools` (a short guide, recipe and capture resources, and six prompts), and answers `resources/*` and `prompts/*` instead of "Method not found". A client that caches `initialize` should reconnect to see them; the operator can turn them off with `DRIFTSTACK_MCP_V2_RESOURCES_PROMPTS_ENABLED=off`.
- The API's own 503 `restarting` (sent before the message is read, while the API restarts for a release) asking for 5 seconds or less is waited out and sent once more, like a short 429; one resend in all, and any other 503 still goes back to the client. Both waits get up to 100 ms of jitter on top.
- README: what Driftstack and its MCP tools do, the key scopes and session limits, and the remote endpoint for clients that connect over HTTP themselves.
- `package.json`: plain-text description and a `homepage` link to the MCP docs.
- `--help` and `--version`; any other argument is refused with exit 2. Empty or blank arguments, `--` and `--stdio` are ignored, so a client config that passes them still starts the bridge.
- A closed or failing stderr (EPIPE) no longer stops the bridge; diagnostics are dropped and answers keep going out.
- Configuration errors say what to change for each case (missing key, a key with spaces, a bad `DRIFTSTACK_BASE_URL`).
- SIGINT/SIGTERM finish the calls in flight (up to 3 seconds) before exiting; a closed stdout exits quietly.
- HTTP 429/503 read `Retry-After`: a short 429 is waited out and sent once more; otherwise the error says how long to wait and carries `data.retry_after_seconds`.

## 0.1.0

- First version: stdio bridge to the Driftstack API at `/v1/mcp`.
