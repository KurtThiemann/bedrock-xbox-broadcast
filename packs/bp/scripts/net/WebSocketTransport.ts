import type { WebSocketConnection } from "./WebSocketConnection.ts";

/** Opens websockets. */
export interface WebSocketTransport {
    /**
     * @param headers Sent with the upgrade request. A `User-Agent` may be replaced by the engine's own.
     * @throws WebSocketError if the connection can't be made
     */
    connect(url: string, headers?: Readonly<Record<string, string>>): Promise<WebSocketConnection>;
}
