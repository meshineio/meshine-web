# DeskConn Web

Browser client for [DeskConn](https://github.com/xconnio/deskconn).
Access your computers, open terminals, manage files, and use remote apps from a
browser.

Use the hosted app at [web.deskconn.com](https://web.deskconn.com), or connect it
to your own DeskConn deployment.

## Capabilities

- **Terminals:** open interactive shells on your machines.
- **Files:** browse, upload, download, and edit remote files.
- **Apps:** launch machine applications and manifest-based interfaces.
- **Access management:** manage machine sharing and invitations.
- **Direct connections:** automatically attempt a peer-to-peer upgrade while the
  routed connection makes the machine available immediately.

## How it connects

Built with Vue, TypeScript, and [XConn](https://github.com/xconnio/xconn), the app
uses browser networking and a shared Rust/WASM protocol engine.

```mermaid
flowchart LR
    B["Browser"]
    H["DeskConn Hub<br/>Relay router"]
    D["Machine daemon"]

    B <-->|"Routed connection"| H
    H <--> D
    B <-->|"Automatic direct upgrade"| D
```

The routed path uses WebTransport or Yamux over WebSocket. Direct connections use WebRTC, negotiated over the
routed session with XConn's managed signaling (`io.xconn.peer.edge.*` in the machine's realm).
The routed session stays open throughout:

- New operations use the direct session while there is one, and the routed one otherwise:
  before it's negotiated, after it's lost, and on machines that don't advertise it.
- A call or stream stays on the session it started on, encrypted with that session's keys.
  If that session is lost it fails; it is never sent again on the other.
- Subscriptions are made on the routed session and last as long as it does.
- The desktop disconnects only when neither session reaches the machine.

For local certificates and
self-hosting configuration, see [deployment](docs/deployment.md).

## Local development

Use Node.js 22.22.2+, 24.15.0+, or 26+ within the supported ranges in
[package.json](package.json).

```sh
npm ci
cp .env.example .env.local
npm run dev
```

Configure `.env.local` for your DeskConn Hub. A working account deployment also
needs [DeskConn Management](https://github.com/xconnio/deskconn-management), its
database, and the registration identity configured by that deployment. Attach a
machine with DeskConn to use its tools.

The default connection settings target a local Hub. See the
[configuration guide](docs/deployment.md#configuration) for each setting.

XConn is installed from npm with its compiled WASM. Normal app builds require
neither a Rust toolchain nor a sibling XConn checkout.

## Build and checks

```sh
npm run type-check
npm run build
npm run preview
```

`build` includes type checking and writes the production app to `dist/`.
`preview` serves that build locally; it is not a production deployment server.

Use `npx eslint .` for a read-only lint check. `npm run lint` applies fixes.
See [testing](docs/testing.md) for browser transport and backend interoperability
tests, and [deployment](docs/deployment.md) for Docker and runtime configuration.

## Runtime apps

The build flag opens manifests that declare `uses` in the shared runtime.
Other manifests use the existing renderer. Each runtime app requires one
enabled app that provides its services. The client has no code for either
app. It asks for permission, naming whether the app can only read or also
make changes, and checks the desktop's current app list before every read
and write. Backgrounding or closing the screen ends the approval.

The desktop needs a Meshine version that lists `uses`. To try it, create
a screen that shows the processes using the most memory.

Create a directory containing this `app.yaml` and a `main.yaml` made by putting
`id: main` on its own line before the contents of
[system.yaml](https://github.com/meshineio/meshine-app-runtime/blob/c90910ce87c945626261772f266e69a1192d169d/examples/runtime/system.yaml).

```yaml
app: {id: processes, name: Processes}
api: {key_exchange: com.deskconn.key.exchange}
requires: [resource-monitor]
uses: {system: io.meshine.system/1}
entry_screen: main
screens: [main.yaml]
```

Run `desk app register <machine> <directory>` as an owner or admin and open
**Processes** in the client. Remove it with
`desk app unregister <machine> processes`.
Close and reopen the panel after replacing its registered manifest.

Build the runtime with Rust and wasm-bindgen CLI matching the pinned crate.

```sh
npm ci
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked
VITE_MESHINE_RUNTIME=true npm run dev
```

The production deployment enables the runtime. Use the same flag with `npm run build` locally. Both commands build the
pinned runtime automatically. Run `npm run runtime:build` before running
`CHROMIUM_BIN=/path/to/chromium npm run runtime:test` to test the panel with
mock desktop calls. Remove the generated `public/meshine-runtime` directory to
exclude the assets from subsequent builds.

Remote Control's `manifests` directory has writable volume and brightness screens.
