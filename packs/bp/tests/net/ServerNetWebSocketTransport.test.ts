import { registerAsync } from "@minecraft/server-gametest";
import { ServerNetWebSocketTransport } from "../../scripts/net/ServerNetWebSocketTransport.ts";
import { WebSocketError } from "../../scripts/net/WebSocketError.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

// Only failures can be tested offline; connecting, sending and closing were probed against a local server in phase 0

registerAsync("ServerNetWebSocketTransport", "refused_connection", async (test) => {
    await new TestAssertions(test).rejects(WebSocketError, new ServerNetWebSocketTransport().connect("ws://127.0.0.1:1/"), "port 1");
    test.succeed();
}).maxTicks(200);

registerAsync("ServerNetWebSocketTransport", "refused_upgrade", async (test) => {
    // BDS's signaling port speaks HTTP but not websockets
    try {
        const connection = await new ServerNetWebSocketTransport().connect("ws://127.0.0.1:19132/v1/join");
        connection.close();
        test.fail("connected");
    } catch (error) {
        test.assert(error instanceof WebSocketError, `expected WebSocketError, got ${String(error)}`);
        console.info(`[ws refused upgrade] ${(error as Error).message}, status ${(error as WebSocketError).status}`);
    }
    test.succeed();
}).maxTicks(200);
