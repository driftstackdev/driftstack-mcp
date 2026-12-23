# @driftstack/mcp

Use Driftstack from any MCP client that starts local servers over stdio (Claude Desktop, Cursor, and others).

Driftstack runs iPhone Safari browser sessions in the cloud. Its MCP server lets an agent start a session, run browser steps in it, read the page, and close it. Steps run as given: no Driftstack AI planning, and no AI credits used.

More on using Driftstack from an MCP client: https://driftstack.io/use-cases/mcp/?utm_source=npm&utm_medium=readme

This package is a small bridge. It reads JSON-RPC messages on stdin, sends each one to the Driftstack API at `/v1/mcp` with your API key, and writes the answers to stdout. It has no runtime dependencies.

## Use

Create an API key in the Driftstack dashboard, then add this to your client's MCP config:

```json
{
  "mcpServers": {
    "driftstack": {
      "command": "npx",
      "args": ["-y", "@driftstack/mcp"],
      "env": { "DRIFTSTACK_API_KEY": "<your key>" }
    }
  }
}
```

Needs Node 18 or newer.

If your client can connect to a remote Streamable HTTP server itself, you can skip this package and point it at `https://api.driftstack.dev/v1/mcp` with `Authorization: Bearer <your key>` and `Accept: application/json` headers.

## Tools

The server defines the tools, not this package; `tools/list` returns the set your account has.

| Tools                                                       | What they do                                                                                              |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| `create_session`, `run_steps`, `close_session`              | Start a session, run 1 to 8 browser steps in order, end the session.                                      |
| `get_screenshot`, `inspect_page`, `inspect_element`         | Take a screenshot; read the page's URL, title and controls; find an element and how a step can locate it. |
| `list_profiles`, `list_proxies`                             | Find the saved profiles and proxies a session can use.                                                    |
| `save_recipe_from_session`, `list_recipes`, `export_script` | Save a session's steps as a recipe and export it as a script.                                             |

The core tools need an API key with the `write` scope; grant `read` + `write` so the same key also covers the other tools, except `list_proxies`, which needs `account_owner`. Each key can hold 2 open MCP sessions by default, and a session with no step for its idle timeout (120 to 180 seconds) closes. The account's purchase check must be enabled. Full reference: <https://docs.driftstack.io/mcp/>.

## Settings

| Variable              | Required | Meaning                                                                                                                                                                                 |
| --------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DRIFTSTACK_API_KEY`  | yes      | Your API key. Sent only as a Bearer token to the API.                                                                                                                                   |
| `DRIFTSTACK_BASE_URL` | no       | API origin. Default and only remote host: `https://api.driftstack.dev`. Plain `http` is allowed only for `localhost`, `127.0.0.1` and `[::1]` (development). No credentials in the URL. |

## What it does and does not do

- One request per line in, one answer per line out. Notifications get no answer.
- JSON-RPC batches are refused (the server does not accept them).
- Redirects are never followed, so the key cannot be sent to another host.
- If the API fails, you get a JSON-RPC error written by this bridge (for example, "check DRIFTSTACK_API_KEY" on 401). The server's response text and your key are never echoed.
- On HTTP 429 the bridge reads `Retry-After`. A wait of 5 seconds or less is waited out and the message is sent once more (a 429 is answered before the message is read, so nothing runs twice). A longer wait, a second 429 or a 503 comes back as a JSON-RPC error that says how long to wait, with the seconds in `error.data.retry_after_seconds`. A 503 is never resent by the bridge.
- Diagnostics go to stderr; stdout carries only protocol messages. If the client closes stderr, diagnostics are dropped and the bridge keeps answering.
- `npx @driftstack/mcp --help` shows the settings; `--version` prints the version. Empty arguments, `--` and `--stdio` are ignored. Any other argument is refused (settings come only from the environment, so a key is never typed on a command line).
- On SIGINT or SIGTERM it stops reading, lets the calls in flight answer for up to 3 seconds, then exits 0. A second signal exits at once. If the client closes stdout, the bridge exits quietly.
- Exit code 2 means a configuration problem (missing key, bad URL) or an unknown argument; the message says what to change and never repeats the key or the URL.

## Library use

```ts
import { createBridge } from '@driftstack/mcp';
const bridge = createBridge({ apiKey: process.env.DRIFTSTACK_API_KEY! });
const lines = await bridge.handleLine('{"jsonrpc":"2.0","id":1,"method":"ping"}');
```

## License

MIT
