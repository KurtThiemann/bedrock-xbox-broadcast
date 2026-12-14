import type { WebSocketCloseReason } from "./WebSocketCloseReason.ts";

/** An open text websocket. */
export interface WebSocketConnection {
    /** @throws WebSocketError if it is closed */
    send(message: string): void;
    /** Does nothing if it is already closed. */
    close(): void;
    isOpen(): boolean;
    /** Called for every text message that arrives. */
    onMessage(listener: (message: string) => void): void;
    /** Called once, when it closes for any reason. */
    onClose(listener: (reason: WebSocketCloseReason) => void): void;
}
