import { WebSocketCloseReason } from "../../scripts/net/WebSocketCloseReason.ts";
import type { WebSocketConnection } from "../../scripts/net/WebSocketConnection.ts";
import { WebSocketError } from "../../scripts/net/WebSocketError.ts";
import type { WebSocketTransport } from "../../scripts/net/WebSocketTransport.ts";

/** One fake socket: records what is sent, and lets the test play the server. */
export class FakeWebSocket implements WebSocketConnection {
    readonly sent: string[] = [];
    private open = true;
    private readonly messageListeners: ((message: string) => void)[] = [];
    private readonly closeListeners: ((reason: WebSocketCloseReason) => void)[] = [];
    /** Called for every sent message, to answer it. */
    onSend?: (message: string, socket: FakeWebSocket) => void;

    constructor(
        readonly url: string,
        readonly headers: Readonly<Record<string, string>>,
    ) {}

    send(message: string): void {
        if (!this.open) {
            throw new WebSocketError(this.url, "Could not send: closed");
        }
        this.sent.push(message);
        this.onSend?.(message, this);
    }

    close(): void {
        this.finish(WebSocketCloseReason.Client);
    }

    isOpen(): boolean {
        return this.open;
    }

    onMessage(listener: (message: string) => void): void {
        this.messageListeners.push(listener);
    }

    onClose(listener: (reason: WebSocketCloseReason) => void): void {
        this.closeListeners.push(listener);
    }

    /** The server sends a message. */
    receive(message: string): void {
        for (const listener of this.messageListeners) {
            listener(message);
        }
    }

    /** The server closes the connection. */
    drop(): void {
        this.finish(WebSocketCloseReason.Server);
    }

    private finish(reason: WebSocketCloseReason): void {
        if (!this.open) {
            return;
        }
        this.open = false;
        for (const listener of this.closeListeners) {
            listener(reason);
        }
    }
}

/** Opens fake sockets. `onConnect` sets each one up, e.g. to answer its messages. */
export class FakeWebSocketTransport implements WebSocketTransport {
    readonly sockets: FakeWebSocket[] = [];
    /** When set, the next connects fail with it. */
    failWith?: WebSocketError;

    constructor(private readonly onConnect: (socket: FakeWebSocket) => void = () => {}) {}

    async connect(url: string, headers: Readonly<Record<string, string>> = {}): Promise<WebSocketConnection> {
        if (this.failWith) {
            throw this.failWith;
        }
        const socket = new FakeWebSocket(url, headers);
        this.sockets.push(socket);
        this.onConnect(socket);
        return socket;
    }

    /** Sockets opened to `url`, oldest first. */
    to(url: string): FakeWebSocket[] {
        return this.sockets.filter((socket) => socket.url === url);
    }

    /** The most recent socket. */
    last(): FakeWebSocket {
        const socket = this.sockets[this.sockets.length - 1];
        if (!socket) {
            throw new Error("No socket was opened");
        }
        return socket;
    }
}
