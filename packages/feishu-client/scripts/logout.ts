import { loadClientConfig } from "../src/config.ts";
import { TokenStore } from "../src/token.ts";

const config = loadClientConfig();
await new TokenStore(config).logout();
console.log(`已清除本地飞书 user token：${config.tokenFile}`);
