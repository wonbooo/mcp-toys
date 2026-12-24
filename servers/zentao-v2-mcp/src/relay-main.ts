import { loadRelayOptions, startRelay } from "./relay.ts";

const options = loadRelayOptions();
const server = startRelay(options);
console.error(
  `zentao token-relay 已启动：http://${options.listenHost ?? "127.0.0.1"}:${server.port} -> ${options.targetBaseUrl}`,
);
