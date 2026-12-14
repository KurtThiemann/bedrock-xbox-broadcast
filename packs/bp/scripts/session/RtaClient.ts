import type { WebSocketConnection } from "../net/WebSocketConnection.ts";
import { WebSocketError } from "../net/WebSocketError.ts";
import type { WebSocketTransport } from "../net/WebSocketTransport.ts";
import type { Scheduler } from "../util/Scheduler.ts";

/**
 * Xbox Live's real-time activity websocket. It gives the connection ID that the session's member points at, keeps the
 * session alive while open, and tells us about friend requests and session changes.
 *
 * Messages are JSON arrays: subscribe `[1, seq, uri]`, its answer `[1, seq, status, subscriptionId, data]`, events
 * `[3, subscriptionId, data]`.
 */
export class RtaClient {
    static readonly URL = "wss://rta.xboxlive.com/connect";
    static readonly CONNECTIONS = "https://sessiondirectory.xboxlive.com/connections/";
    /** How long to wait for the connection ID. */
    static readonly TIMEOUT_MS = 10_000;

    private socket?: WebSocketConnection;
    private readonly friendRequestListeners: (() => void)[] = [];
    private readonly sessionChangeListeners: (() => void)[] = [];
    private readonly closeListeners: (() => void)[] = [];

    constructor(
        private readonly transport: WebSocketTransport,
        private readonly scheduler: Scheduler,
    ) {}

    /**
     * Opens the socket and subscribes to session connections and to the account's friends.
     *
     * @param authorization `XBL3.0 x=…` header
     * @returns The connection ID
     * @throws WebSocketError if it can't connect or no connection ID arrives in time
     */
    async connect(authorization: string, xuid: string): Promise<string> {
        this.close();
        const socket = await this.transport.connect(RtaClient.URL, { Authorization: authorization });
        this.socket = socket;
        const result = new Promise<string>((resolve, reject) => {
            let connectionId: string | undefined;
            const timeout = this.scheduler.timeout(() => {
                reject(new WebSocketError(RtaClient.URL, "No connection ID within 10 seconds"));
                socket.close();
            }, RtaClient.TIMEOUT_MS);
            socket.onMessage((message) => {
                const id = this.handle(message);
                if (id !== undefined && connectionId === undefined) {
                    connectionId = id;
                    timeout.cancel();
                    socket.send(JSON.stringify([1, 2, `https://social.xboxlive.com/users/xuid(${xuid})/friends`]));
                    resolve(id);
                }
            });
            socket.onClose(() => {
                timeout.cancel();
                if (connectionId === undefined) {
                    reject(new WebSocketError(RtaClient.URL, "Closed before a connection ID arrived"));
                }
                if (this.socket === socket) {
                    this.socket = undefined;
                    for (const listener of this.closeListeners) {
                        listener();
                    }
                }
            });
        });
        // The caller handles the rejection; this keeps the engine from reporting one that happens during `send`
        result.catch(() => undefined);
        socket.send(JSON.stringify([1, 1, RtaClient.CONNECTIONS]));
        return result;
    }

    isOpen(): boolean {
        return this.socket?.isOpen() ?? false;
    }

    /** Closes the socket without telling the close listeners. */
    close(): void {
        const socket = this.socket;
        this.socket = undefined;
        socket?.close();
    }

    /** Someone sent the account a friend request. */
    onFriendRequest(listener: () => void): void {
        this.friendRequestListeners.push(listener);
    }

    /** The session changed, e.g. a player joined it. */
    onSessionChange(listener: () => void): void {
        this.sessionChangeListeners.push(listener);
    }

    /** The server closed the socket or the connection dropped. */
    onClose(listener: () => void): void {
        this.closeListeners.push(listener);
    }

    /** @returns The connection ID, if this message carried it */
    private handle(message: string): string | undefined {
        let parts: unknown;
        try {
            parts = JSON.parse(message);
        } catch {
            return undefined;
        }
        if (!Array.isArray(parts)) {
            return undefined;
        }
        if (parts[0] === 1) {
            const data = parts[4] as { ConnectionId?: unknown } | undefined;
            return typeof data?.ConnectionId === "string" ? data.ConnectionId : undefined;
        }
        if (parts[0] === 3 && typeof parts[2] === "object" && parts[2] !== null) {
            const data = parts[2] as Record<string, unknown>;
            if (data.NotificationType === "IncomingFriendRequestCountChanged") {
                RtaClient.notify(this.friendRequestListeners);
            }
            if ("ncid" in data) {
                RtaClient.notify(this.sessionChangeListeners);
            }
        }
        return undefined;
    }

    private static notify(listeners: (() => void)[]): void {
        for (const listener of listeners) {
            listener();
        }
    }
}
