import { WebSocketClientCloseReasons, type WebSocketClient } from "@minecraft/server-net";
import { WebSocketCloseReason } from "./WebSocketCloseReason.ts";
import type { WebSocketConnection } from "./WebSocketConnection.ts";
import { WebSocketError } from "./WebSocketError.ts";

/** A websocket from `@minecraft/server-net`. */
export class ServerNetWebSocketConnection implements WebSocketConnection {
    private readonly messageListeners: ((message: string) => void)[] = [];
    private readonly closeListeners: ((reason: WebSocketCloseReason) => void)[] = [];
    private closed = false;

    constructor(
        private readonly client: WebSocketClient,
        private readonly url: string,
    ) {
        client.afterEvents.message.subscribe((event) => {
            for (const listener of this.messageListeners) {
                listener(event.message);
            }
        });
        client.afterEvents.close.subscribe((event) => this.handleClose(ServerNetWebSocketConnection.toReason(event.reason)));
    }

    send(message: string): void {
        try {
            this.client.send(message);
        } catch (error) {
            throw new WebSocketError(this.url, `Could not send: ${error instanceof Error ? error.message : String(error)}`, undefined, { cause: error });
        }
    }

    close(): void {
        if (this.client.isOpen) {
            this.client.close();
        }
    }

    isOpen(): boolean {
        return !this.closed && this.client.isOpen;
    }

    onMessage(listener: (message: string) => void): void {
        this.messageListeners.push(listener);
    }

    onClose(listener: (reason: WebSocketCloseReason) => void): void {
        this.closeListeners.push(listener);
    }

    private handleClose(reason: WebSocketCloseReason): void {
        if (this.closed) {
            return;
        }
        this.closed = true;
        for (const listener of this.closeListeners) {
            listener(reason);
        }
    }

    private static toReason(reason: WebSocketClientCloseReasons): WebSocketCloseReason {
        switch (reason) {
            case WebSocketClientCloseReasons.ClosedByClient:
                return WebSocketCloseReason.Client;
            case WebSocketClientCloseReasons.IncomingPayloadsTooLarge:
                return WebSocketCloseReason.TooLarge;
            default:
                return WebSocketCloseReason.Server;
        }
    }
}
