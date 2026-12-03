# FreeLLMAPI payload

Deskling downloads the router payload at first launch from the `dsh-freellmapi@1.2.12`
npm package (the DeepSeek Harness plugin), which bundles FreeLLMAPI's server and client
builds. The app extracts the `vendor/` payload (`server-dist`, `node_modules`,
`client-dist`) plus the licenses into the app data directory. The tarball is verified
against a pinned sha256 before extraction (see `src-tauri/src/bootstrap.rs`).

- `server-dist/` — FreeLLMAPI router (Node, ESM)
- `node_modules/` — the router's production dependencies
- `LICENSE` / `LICENSE.dsh-freellmapi` — MIT licenses for FreeLLMAPI and the wrapper package

Deskling does not use the DSH plugin code — only this router payload, launched as a child
Node process by `src-tauri/src/freellmapi.rs`. This notice is the only file here kept in
Git; any payload files you see are leftovers from a previous vendored build and are
ignored.
