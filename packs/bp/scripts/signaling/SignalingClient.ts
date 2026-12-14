import type { WebSocketConnection } from "../net/WebSocketConnection.ts";
import { WebSocketError } from "../net/WebSocketError.ts";
import type { WebSocketTransport } from "../net/WebSocketTransport.ts";
import type { DeterministicRandom } from "../crypto/DeterministicRandom.ts";
import type { ScheduledTask } from "../util/ScheduledTask.ts";
import type { Scheduler } from "../util/Scheduler.ts";

/** A JSON-RPC request we sent and haven't had an answer to. */
interface PendingRequest {
    resolve: (result: unknown) => void;
    reject: (error: Error) => void;
}

/**
 * Minecraft's signaling service: a JSON-RPC 2.0 websocket that carries NetherNet negotiation messages between players,
 * addressed by the `pmid` of their MCToken. Messages to us arrive as `Signaling_ReceiveMessage_v1_0`; each gets a
 * result and a delivery notification back to its sender. We send with `Signaling_SendClientMessage_v1_0`.
 */
export class SignalingClient {
    static readonly URL = "wss://signal.franchise.minecraft-services.net/ws/v1.0/messaging/connect";
    static readonly TURN_AUTH = "Signaling_TurnAuth_v1_0";
    static readonly SEND_MESSAGE = "Signaling_SendClientMessage_v1_0";
    static readonly RECEIVE_MESSAGE = "Signaling_ReceiveMessage_v1_0";
    static readonly PING = "System_Ping_v1_0";
    static readonly PONG = "System_Pong_v1_0";
    static readonly WEBRTC = "Signaling_WebRtc_v1_0";
    static readonly DELIVERY = "Signaling_DeliveryNotification_V1_0";
    /** How long the service has to answer the first request. */
    static readonly CONNECT_TIMEOUT_MS = 10_000;
    /** Keepalive ping period; a ping still unanswered when the next one is due counts as a lost connection. */
    static readonly PING_INTERVAL_MS = 50_000;

    private socket?: WebSocketConnection;
    private pingTask?: ScheduledTask;
    /** The last keepalive ping's request ID */
    private pingId?: string;
    private readonly pending = new Map<string, PendingRequest>();
    private readonly signalListeners: ((from: string, signal: string) => void)[] = [];
    private readonly closeListeners: (() => void)[] = [];

    constructor(
        private readonly transport: WebSocketTransport,
        private readonly scheduler: Scheduler,
        private readonly random: DeterministicRandom,
    ) {}

    /**
     * Connects and waits until the service answers its first request (TURN credentials, which we don't need).
     *
     * @param authorization The `MCToken …` header
     * @throws WebSocketError if it can't connect or the service doesn't answer in time
     */
    async connect(authorization: string): Promise<void> {
        this.close();
        const socket = await this.transport.connect(SignalingClient.URL, {
            Authorization: authorization,
            "session-id": this.random.nextUuid(),
            "request-id": this.random.nextUuid(),
        });
        this.socket = socket;
        socket.onMessage((message) => this.handle(message));
        socket.onClose(() => {
            if (this.socket !== socket) {
                return;
            }
            this.socket = undefined;
            this.stop(new WebSocketError(SignalingClient.URL, "The signaling connection closed"));
            for (const listener of this.closeListeners) {
                listener();
            }
        });
        const answered = this.request(SignalingClient.TURN_AUTH, {});
        const timeout = this.scheduler.timeout(() => {
            this.fail(socket, "No answer from the signaling service within 10 seconds");
        }, SignalingClient.CONNECT_TIMEOUT_MS);
        try {
            await answered;
        } finally {
            timeout.cancel();
        }
        this.pingTask = this.scheduler.interval(() => this.ping(socket), SignalingClient.PING_INTERVAL_MS);
    }

    isOpen(): boolean {
        return this.socket?.isOpen() ?? false;
    }

    /** Closes the socket without telling the close listeners. */
    close(): void {
        const socket = this.socket;
        this.socket = undefined;
        this.stop(new WebSocketError(SignalingClient.URL, "Closed"));
        socket?.close();
    }

    /**
     * Sends a NetherNet signal to a player.
     *
     * @param to The player's signaling ID (`From` of their messages)
     * @param networkId Our NetherNet ID, as advertised in the session
     * @throws WebSocketError if not connected
     */
    send(to: string, networkId: string, signal: string): void {
        if (this.socket === undefined) {
            throw new WebSocketError(SignalingClient.URL, "Not connected");
        }
        this.sendMessage(to, { params: { netherNetId: networkId, message: signal }, jsonrpc: "2.0", method: SignalingClient.WEBRTC });
    }

    /** A player sent a NetherNet signal. */
    onSignal(listener: (from: string, signal: string) => void): void {
        this.signalListeners.push(listener);
    }

    /** The service closed the connection, it dropped, or it stopped answering. */
    onClose(listener: () => void): void {
        this.closeListeners.push(listener);
    }

    private handle(text: string): void {
        let json: Record<string, unknown>;
        try {
            const value: unknown = JSON.parse(text);
            if (typeof value !== "object" || value === null || Array.isArray(value)) {
                return;
            }
            json = value as Record<string, unknown>;
        } catch {
            return;
        }
        if ("result" in json || ("error" in json && "id" in json)) {
            this.handleResponse(json);
        } else if (typeof json.method === "string") {
            this.handleRequest(json.method, json.id, json.params);
        }
    }

    private handleResponse(json: Record<string, unknown>): void {
        const id = typeof json.id === "string" ? json.id : undefined;
        const request = id === undefined ? undefined : this.pending.get(id);
        if (id === undefined || request === undefined) {
            return;
        }
        this.pending.delete(id);
        const error = json.error as { message?: unknown } | null | undefined;
        if (error !== undefined && error !== null) {
            request.reject(new WebSocketError(SignalingClient.URL, `Signaling error: ${typeof error.message === "string" ? error.message : JSON.stringify(error)}`));
        } else {
            request.resolve(json.result);
        }
    }

    private handleRequest(method: string, id: unknown, params: unknown): void {
        if (id !== undefined && id !== null) {
            this.write({ id, result: null, jsonrpc: "2.0" });
        }
        if (method !== SignalingClient.RECEIVE_MESSAGE) {
            return;
        }
        for (const message of Array.isArray(params) ? params : [params]) {
            this.receive(message);
        }
    }

    /** One delivered message: confirm it to the sender, then pass on its signal. */
    private receive(message: unknown): void {
        if (typeof message !== "object" || message === null) {
            return;
        }
        const { From: from, Message: raw, Id: messageId } = message as Record<string, unknown>;
        if (typeof from !== "string" || typeof raw !== "string") {
            return;
        }
        this.sendMessage(from, {
            params: { messageId: typeof messageId === "string" ? messageId : this.random.nextUuid() },
            jsonrpc: "2.0",
            method: SignalingClient.DELIVERY,
        });
        let inner: { method?: unknown; params?: { message?: unknown } };
        try {
            inner = JSON.parse(raw) as typeof inner;
        } catch {
            return;
        }
        if (inner?.method === SignalingClient.WEBRTC && typeof inner.params?.message === "string") {
            const signal = inner.params.message;
            for (const listener of this.signalListeners) {
                listener(from, signal);
            }
        }
    }

    private sendMessage(to: string, inner: object): void {
        void this.request(SignalingClient.SEND_MESSAGE, { toPlayerId: to, messageId: this.random.nextUuid(), message: JSON.stringify(inner) }).catch(
            () => undefined,
        );
    }

    private ping(socket: WebSocketConnection): void {
        if (this.pingId !== undefined && this.pending.has(this.pingId)) {
            this.fail(socket, "The signaling service stopped answering pings");
            return;
        }
        this.pingId = this.random.nextUuid();
        void this.request(SignalingClient.PING, {}, this.pingId).catch(() => undefined);
    }

    /** @throws nothing; a failed send rejects the result */
    private request(method: string, params: object, id = this.random.nextUuid()): Promise<unknown> {
        const result = new Promise<unknown>((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
        });
        // A failed send rejects before the caller awaits; the caller still sees the rejection
        result.catch(() => undefined);
        try {
            this.write({ params, jsonrpc: "2.0", method, id });
        } catch (error) {
            const request = this.pending.get(id);
            this.pending.delete(id);
            request?.reject(error instanceof Error ? error : new Error(String(error)));
        }
        return result;
    }

    private write(json: object): void {
        if (this.socket === undefined) {
            throw new WebSocketError(SignalingClient.URL, "Not connected");
        }
        this.socket.send(JSON.stringify(json));
    }

    /** Gives up on a socket that stopped answering; listeners hear of it as a close. */
    private fail(socket: WebSocketConnection, reason: string): void {
        if (this.socket !== socket) {
            return;
        }
        this.socket = undefined;
        this.stop(new WebSocketError(SignalingClient.URL, reason));
        socket.close();
        for (const listener of this.closeListeners) {
            listener();
        }
    }

    private stop(error: Error): void {
        this.pingTask?.cancel();
        this.pingTask = undefined;
        for (const request of this.pending.values()) {
            request.reject(error);
        }
        this.pending.clear();
    }
}
