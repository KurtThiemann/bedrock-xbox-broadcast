import { HttpHeader, WebSocketConnectionFailedError, websocket } from "@minecraft/server-net";
import { ServerNetWebSocketConnection } from "./ServerNetWebSocketConnection.ts";
import type { WebSocketConnection } from "./WebSocketConnection.ts";
import type { WebSocketTransport } from "./WebSocketTransport.ts";
import { WebSocketError } from "./WebSocketError.ts";

/** Websockets over `@minecraft/server-net`. */
export class ServerNetWebSocketTransport implements WebSocketTransport {
    async connect(url: string, headers: Readonly<Record<string, string>> = {}): Promise<WebSocketConnection> {
        try {
            const client = await websocket.connect(
                url,
                Object.entries(headers).map(([name, value]) => new HttpHeader(name, value)),
            );
            return new ServerNetWebSocketConnection(client, url);
        } catch (error) {
            if (error instanceof WebSocketConnectionFailedError) {
                // errorCode is the HTTP status of a refused upgrade, or 0 when no server answered
                const status = error.errorCode > 0 ? error.errorCode : undefined;
                const message = status ? `Upgrade refused with HTTP ${status}` : "Could not connect";
                throw new WebSocketError(url, message, status, { cause: error });
            }
            const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
            throw new WebSocketError(url, `Could not connect: ${reason}`, undefined, { cause: error });
        }
    }
}
