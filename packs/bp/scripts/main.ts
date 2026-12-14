// Must stay the first import: it patches BigInt.prototype.toString when evaluated, before noble loads
import "./crypto/BigIntToStringPatch.ts";
import { BroadcastConfig } from "./config/BroadcastConfig.ts";
import { ServerVariableSource } from "./config/ServerVariableSource.ts";
import { ServerNetHttpTransport } from "./net/ServerNetHttpTransport.ts";
import { ServerNetWebSocketTransport } from "./net/ServerNetWebSocketTransport.ts";
import { ServerPinger } from "./remote/ServerPinger.ts";
import { WorldPropertyStorage } from "./storage/WorldPropertyStorage.ts";
import { TickScheduler } from "./util/TickScheduler.ts";
import { XboxBroadcast } from "./XboxBroadcast.ts";

const transport = new ServerNetHttpTransport();
new XboxBroadcast(
    new BroadcastConfig(new ServerVariableSource()),
    new ServerPinger(transport),
    transport,
    new ServerNetWebSocketTransport(),
    new TickScheduler(),
    new WorldPropertyStorage(),
).start();
