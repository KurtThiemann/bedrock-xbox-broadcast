import type { AuthManager } from "../../scripts/auth/AuthManager.ts";
import { DeterministicRandom } from "../../scripts/crypto/DeterministicRandom.ts";
import { HttpError } from "../../scripts/net/HttpError.ts";
import { HttpErrorKind } from "../../scripts/net/HttpErrorKind.ts";
import { HttpResponse } from "../../scripts/net/HttpResponse.ts";
import { RemoteTarget } from "../../scripts/remote/RemoteTarget.ts";
import { ServerPinger } from "../../scripts/remote/ServerPinger.ts";
import { PresenceClient } from "../../scripts/session/PresenceClient.ts";
import { LobbySession } from "../../scripts/session/LobbySession.ts";
import { RtaClient } from "../../scripts/session/RtaClient.ts";
import { SessionDirectoryClient } from "../../scripts/session/SessionDirectoryClient.ts";
import { SessionPublisher } from "../../scripts/session/SessionPublisher.ts";
import { SignalingClient } from "../../scripts/signaling/SignalingClient.ts";
import { FakeAuthBackend } from "../auth/FakeAuthBackend.ts";
import { FakeHttpTransport } from "../util/FakeHttpTransport.ts";
import { type FakeWebSocket, FakeWebSocketTransport } from "../util/FakeWebSocketTransport.ts";
import { RecordingLogger } from "../util/RecordingLogger.ts";
import { TestBytes } from "../util/TestBytes.ts";

/** What the fake directory keeps per session. */
export interface FakeSession {
    /** The last body PUT with session properties */
    body: SessionBody;
    /** Members besides the host */
    guests: string[];
    closed: boolean;
}

/** The parts of a session document the tests look at. */
export interface SessionBody {
    members?: { me: { properties: { system: { connection: string } } } };
    properties: {
        system: { closed: boolean };
        custom: {
            hostName: string;
            worldName: string;
            MemberCount: number;
            MaxMemberCount: number;
            Joinability: string;
            SupportedConnections: { NetherNetId: number; PmsgId: string }[];
            nonces: Record<string, string>;
        };
    };
}

/**
 * The Xbox services a session needs (session directory, handles, presence, privacy, RTA, signaling), the server's
 * `/v1/join`, and a signed-in account on a `FakeAuthBackend`.
 */
export class FakeXboxServices {
    static readonly TARGET = new RemoteTarget("127.0.0.1", 19132);
    static readonly VERSION = "1.26.70";
    static readonly HOST_XUID = "2535400000000001";
    static readonly SESSION_URL = /^https:\/\/sessiondirectory\.xboxlive\.com\/serviceconfigs\/[^/]+\/sessionTemplates\/MinecraftLobby\/sessions\/([^/]+)$/;

    readonly auth = new FakeAuthBackend();
    readonly scheduler = this.auth.scheduler;
    readonly transport = this.auth.transport;
    readonly logger = new RecordingLogger();
    readonly sessions = new Map<string, FakeSession>();
    /** Session IDs handles were created for, in order */
    readonly handles: string[] = [];
    /** Times of presence heartbeats */
    readonly heartbeats: number[] = [];
    readonly webSockets = new FakeWebSocketTransport((socket) =>
        socket.url === RtaClient.URL ? this.answerRta(socket) : this.answerSignaling(socket),
    );
    /** Whether the fake signaling service answers requests */
    signalingAnswers = true;
    /** What `/v1/join` reports */
    status = { protocol: 2259, version: FakeXboxServices.VERSION, name: "My Server", level: "world", players: 3, maxPlayers: 10, gameType: 0 };
    pingFails = false;
    heartbeatAfter = "60";
    sharePresence = "Everyone";
    /** Answers for the next requests to these `METHOD kind` keys (`PUT session`, `POST handle`), used once each */
    readonly failures = new Map<string, number[]>();
    private connections = 0;

    constructor() {
        // Like BDS: plain HTTP only, so HTTPS fails the handshake
        const https = FakeXboxServices.TARGET.getJoinUrl(true);
        const http = FakeXboxServices.TARGET.getJoinUrl(false);
        this.transport.on("GET", https, () =>
            this.pingFails
                ? new HttpError(HttpErrorKind.Refused, https, "Connection refused")
                : new HttpError(HttpErrorKind.Failed, https, "Request failed (0x80004005)"),
        );
        this.transport.on("GET", http, () =>
            this.pingFails ? new HttpError(HttpErrorKind.Refused, http, "Connection refused") : new HttpResponse(200, JSON.stringify(this.status)),
        );
        this.transport.on("PUT", FakeXboxServices.SESSION_URL, (request) => {
            const id = FakeXboxServices.SESSION_URL.exec(request.url)![1]!;
            const failure = this.takeFailure("PUT session");
            if (failure) {
                return failure;
            }
            const body = JSON.parse(request.body ?? "{}") as SessionBody;
            const session = this.sessions.get(id) ?? { body, guests: [], closed: false };
            if (body.properties.system.closed) {
                session.closed = true;
            } else {
                session.body = body;
            }
            this.sessions.set(id, session);
            return this.membersResponse(session);
        });
        this.transport.on("GET", FakeXboxServices.SESSION_URL, (request) => {
            const session = this.sessions.get(FakeXboxServices.SESSION_URL.exec(request.url)![1]!);
            return session ? this.membersResponse(session) : new HttpResponse(404, "");
        });
        this.transport.on("POST", SessionDirectoryClient.HANDLES_URL, (request) => {
            const failure = this.takeFailure("POST handle");
            if (failure) {
                return failure;
            }
            const name = (JSON.parse(request.body ?? "{}") as { sessionRef: { name: string } }).sessionRef.name;
            this.handles.push(name);
            return FakeHttpTransport.json(201, { id: `handle-${this.handles.length}`, sessionRef: { name } });
        });
        this.transport.on("POST", PresenceClient.getPresenceUrl(FakeXboxServices.HOST_XUID), () => {
            this.heartbeats.push(this.scheduler.now());
            return new HttpResponse(200, "", [["X-Heartbeat-After", this.heartbeatAfter]]);
        });
        this.transport.on("GET", PresenceClient.PRIVACY_URL, () =>
            FakeHttpTransport.json(200, { settings: [{ setting: "ShareIdentity", value: "Everyone" }, { setting: "SharePresence", value: this.sharePresence }] }),
        );
    }

    /** Signs the account in, as startup does before publishing. */
    async signIn(): Promise<AuthManager> {
        const manager = this.auth.createManager();
        await manager.getCredentials(FakeXboxServices.VERSION);
        return manager;
    }

    createPublisher(credentials: AuthManager, updateIntervalMs = 30_000): SessionPublisher {
        const random = new DeterministicRandom(TestBytes.filler(32, 9));
        return new SessionPublisher({
            directory: new SessionDirectoryClient(this.transport),
            presence: new PresenceClient(this.transport),
            rta: new RtaClient(this.webSockets, this.scheduler),
            signaling: new SignalingClient(this.webSockets, this.scheduler, random),
            netherNetId: LobbySession.createNetherNetId(random),
            pinger: new ServerPinger(this.transport),
            target: FakeXboxServices.TARGET,
            credentials,
            scheduler: this.scheduler,
            random,
            logger: this.logger,
            updateIntervalMs,
        });
    }

    /** Moves the clock and waits for the work it set off. */
    async advance(publisher: SessionPublisher, ms: number): Promise<void> {
        this.scheduler.advance(ms);
        await publisher.idle();
        // Work that finished may have scheduled timers that are due already (e.g. the first heartbeat)
        this.scheduler.advance(0);
        await publisher.idle();
    }

    /** The open session the handle points at. */
    current(): FakeSession & { id: string } {
        const id = this.handles[this.handles.length - 1];
        const session = id === undefined ? undefined : this.sessions.get(id);
        if (id === undefined || session === undefined) {
            throw new Error("No session was published");
        }
        return { id, ...session };
    }

    /** Session PUTs (not closes) so far. */
    countPuts(): number {
        return this.transport.requests.filter((r) => r.method === "PUT" && FakeXboxServices.SESSION_URL.test(r.url) && !r.body?.includes('"closed":true')).length;
    }

    countRequests(method: string, url: string | RegExp): number {
        return this.transport.requests.filter((r) => r.method === method && (typeof url === "string" ? r.url === url : url.test(r.url))).length;
    }

    /** The newest RTA socket. */
    rta(): FakeWebSocket {
        return this.webSockets.to(RtaClient.URL).at(-1)!;
    }

    /** The newest signaling socket. */
    signaling(): FakeWebSocket {
        return this.webSockets.to(SignalingClient.URL).at(-1)!;
    }

    /** Sends a session-change event over the current RTA socket. */
    tapSession(): void {
        this.rta().receive(JSON.stringify([3, 1, { shoulderTaps: [{ resource: "x", changeNumber: 2 }], ncid: "n1" }]));
    }

    /** The next answer to `key` is this HTTP status. */
    failNext(key: "PUT session" | "POST handle", ...statuses: number[]): void {
        this.failures.set(key, [...(this.failures.get(key) ?? []), ...statuses]);
    }

    private takeFailure(key: string): HttpResponse | undefined {
        const status = this.failures.get(key)?.shift();
        return status === undefined ? undefined : new HttpResponse(status, "");
    }

    private membersResponse(session: FakeSession): HttpResponse {
        const members: Record<string, object> = {};
        [FakeXboxServices.HOST_XUID, ...session.guests].forEach((xuid, i) => {
            members[String(i)] = { constants: { system: { xuid, initialize: i === 0 } }, gamertag: `Player${i}` };
        });
        return FakeHttpTransport.json(200, { members, properties: session.body.properties });
    }

    /** Answers every JSON-RPC request with an empty result, while `signalingAnswers` is on. */
    private answerSignaling(socket: FakeWebSocket): void {
        socket.onSend = (message, s) => {
            const json = JSON.parse(message) as { id?: string; method?: string };
            if (this.signalingAnswers && json.method !== undefined && json.id !== undefined) {
                s.receive(JSON.stringify({ id: json.id, result: json.method === SignalingClient.TURN_AUTH ? { TurnAuthServers: [] } : null, jsonrpc: "2.0" }));
            }
        };
    }

    private answerRta(socket: FakeWebSocket): void {
        const id = `conn-${++this.connections}`;
        socket.onSend = (message, s) => {
            const [type, sequence] = JSON.parse(message) as [number, number, string];
            if (type !== 1) {
                return;
            }
            const data = sequence === 1 ? { ConnectionId: id } : { NotificationType: "None" };
            s.receive(JSON.stringify([1, sequence, 0, `sub-${sequence}`, data]));
        };
    }
}
