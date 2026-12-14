import type { Credentials } from "../auth/Credentials.ts";
import type { DeterministicRandom } from "../crypto/DeterministicRandom.ts";
import type { RemoteTarget } from "../remote/RemoteTarget.ts";
import type { ServerPinger } from "../remote/ServerPinger.ts";
import type { ServerStatus } from "../remote/ServerStatus.ts";
import type { SignalingClient } from "../signaling/SignalingClient.ts";
import type { Logger } from "../util/Logger.ts";
import type { ScheduledTask } from "../util/ScheduledTask.ts";
import type { Scheduler } from "../util/Scheduler.ts";
import { SerialQueue } from "../util/SerialQueue.ts";
import type { CredentialSource } from "./CredentialSource.ts";
import { LobbySession } from "./LobbySession.ts";
import { MemberNonces } from "./MemberNonces.ts";
import { PresenceClient } from "./PresenceClient.ts";
import { PresenceHeartbeat } from "./PresenceHeartbeat.ts";
import type { RtaClient } from "./RtaClient.ts";
import type { SessionDirectoryClient } from "./SessionDirectoryClient.ts";

export interface SessionPublisherSetup {
    directory: SessionDirectoryClient;
    presence: PresenceClient;
    rta: RtaClient;
    /** Minecraft's signaling, where joins arrive; connected before the session is published */
    signaling: SignalingClient;
    /** Our NetherNet ID, advertised in the session (see `LobbySession.createNetherNetId`) */
    netherNetId: number;
    pinger: ServerPinger;
    target: RemoteTarget;
    credentials: CredentialSource;
    scheduler: Scheduler;
    random: DeterministicRandom;
    logger: Logger;
    /** How often to ping the server and update the session */
    updateIntervalMs: number;
}

/**
 * Publishes the server as a `MinecraftLobby` session that friends of the account see, and keeps it current: pings the
 * server every interval and updates the session, gives joining members nonces, moves to a fresh session before it
 * fills up, and publishes everything again when the RTA or signaling connection drops, or the device token or `pmid`
 * changes.
 *
 * All work runs one task at a time; failures are logged and retried.
 */
export class SessionPublisher {
    /** The template allows 30 members; rotating at 28 leaves room for joins in progress. */
    static readonly ROTATE_MEMBER_COUNT = 28;
    /** How long a rotated-away session stays open, so joins in progress can finish. */
    static readonly ROTATE_GRACE_MS = 30_000;
    static readonly RETRY_MIN_MS = 5_000;
    static readonly RETRY_MAX_MS = 120_000;
    /** Failed updates in a row after which the session is published again from scratch. */
    static readonly MAX_UPDATE_FAILURES = 3;

    private readonly queue = new SerialQueue();
    private readonly nonces: MemberNonces;
    private readonly heartbeat: PresenceHeartbeat;
    private readonly memberListeners: ((xuids: readonly string[]) => void)[] = [];
    /** Set while the session is published; unset while (re)creating it or waiting to retry. */
    private session?: LobbySession;
    private status?: ServerStatus;
    private deviceToken?: string;
    private updateTask?: ScheduledTask;
    private retryTask?: ScheduledTask;
    private retryMs = SessionPublisher.RETRY_MIN_MS;
    private updateFailures = 0;
    private pingFailing = false;
    private announced = false;
    private stopped = false;

    constructor(private readonly setup: SessionPublisherSetup) {
        this.nonces = new MemberNonces(setup.random);
        this.heartbeat = new PresenceHeartbeat(setup.presence, setup.scheduler, this.queue, () => this.getCredentials(), setup.logger);
        setup.rta.onClose(() => this.onConnectionLost("Xbox Live"));
        setup.signaling.onClose(() => this.onConnectionLost("Minecraft's signaling service"));
        setup.rta.onSessionChange(() => void this.queue.run(() => this.syncMembers()));
    }

    /** Publishes the session and keeps it updated until `stop`. Resolves after the first attempt. */
    start(): Promise<void> {
        this.updateTask = this.setup.scheduler.interval(() => void this.queue.run(() => this.update()), this.setup.updateIntervalMs);
        return this.queue.run(() => this.create());
    }

    /** Stops updating and disconnects. The session expires on its own once its member is gone. */
    stop(): void {
        this.stopped = true;
        this.updateTask?.cancel();
        this.retryTask?.cancel();
        this.heartbeat.stop();
        this.session = undefined;
        this.setup.rta.close();
        this.setup.signaling.close();
    }

    /** Called with the XUIDs of the other members whenever the session's members are read. */
    onMembers(listener: (xuids: readonly string[]) => void): void {
        this.memberListeners.push(listener);
    }

    /** The published session, if there is one. */
    getSession(): LobbySession | undefined {
        return this.session;
    }

    /** Resolves when no work is queued, for tests. */
    idle(): Promise<void> {
        return this.queue.idle();
    }

    /** Publishes a new session; on failure, tries again later with growing delays. */
    private async create(): Promise<void> {
        if (this.stopped) {
            return;
        }
        this.retryTask?.cancel();
        this.retryTask = undefined;
        this.session = undefined;
        try {
            await this.publishNew();
            this.retryMs = SessionPublisher.RETRY_MIN_MS;
            this.updateFailures = 0;
        } catch (error) {
            this.setup.rta.close();
            this.setup.signaling.close();
            const seconds = this.retryMs / 1000;
            this.setup.logger.error(`Couldn't publish the session, trying again in ${seconds} s`, error);
            this.retryTask = this.setup.scheduler.timeout(() => void this.queue.run(() => this.create()), this.retryMs);
            this.retryMs = Math.min(this.retryMs * 2, SessionPublisher.RETRY_MAX_MS);
        }
    }

    private async publishNew(): Promise<void> {
        const status = await this.setup.pinger.ping(this.setup.target);
        this.status = status;
        const credentials = await this.setup.credentials.getCredentials(status.version);
        const header = credentials.getXboxLiveHeader();
        await this.setup.signaling.connect(credentials.minecraft.authorizationHeader);
        const connectionId = await this.setup.rta.connect(header, credentials.profile.xuid);
        const session = new LobbySession(
            this.setup.random.nextUuid(),
            credentials.profile.xuid,
            connectionId,
            this.setup.netherNetId,
            credentials.minecraft.getPmid(),
            this.setup.random.nextUuid(),
        );
        this.nonces.clear();
        const members = await this.put(session, status, credentials);
        await this.setup.directory.createHandle(session.id, header);
        this.session = session;
        this.deviceToken = credentials.deviceToken.token;
        if (!this.announced) {
            this.announced = true;
            await this.announce(session, status, credentials);
        }
        this.heartbeat.start();
        await this.checkMembers(members, credentials);
    }

    private async announce(session: LobbySession, status: ServerStatus, credentials: Credentials): Promise<void> {
        const gamertag = credentials.profile.gamertag;
        const body = session.createBody(status, gamertag, {}) as { properties: { custom: { hostName: string } } };
        this.setup.logger.info(`Broadcasting "${body.properties.custom.hostName}" to the friends of ${gamertag}.`);
        if ((await this.setup.presence.isPresenceVisible(credentials.getXboxLiveHeader())) === false) {
            this.setup.logger.warn(
                `${gamertag}'s privacy setting "Others can see if you're online" is "Only me", so friends won't see the server. ` +
                    "Change it at https://www.xbox.com/settings/privacy-and-safety",
            );
        }
    }

    /** Pings the server and updates the session with what it reports. */
    private async update(): Promise<void> {
        if (this.session === undefined || this.stopped) {
            return;
        }
        let status: ServerStatus;
        try {
            status = await this.setup.pinger.ping(this.setup.target);
        } catch (error) {
            if (!this.pingFailing) {
                this.setup.logger.warn("Can't reach the server, keeping the session as it is", error);
            }
            this.pingFailing = true;
            return;
        }
        if (this.pingFailing) {
            this.setup.logger.info("The server answers again.");
            this.pingFailing = false;
        }
        this.status = status;
        try {
            const credentials = await this.setup.credentials.getCredentials(status.version);
            if (credentials.deviceToken.token !== this.deviceToken) {
                this.setup.logger.info("The device token changed, publishing the session again.");
                await this.create();
                return;
            }
            if (credentials.minecraft.getPmid() !== this.session.pmid) {
                this.setup.logger.info("The signaling ID changed, publishing the session again.");
                await this.create();
                return;
            }
            const lost = !this.setup.rta.isOpen() ? "Xbox Live" : !this.setup.signaling.isOpen() ? "Minecraft's signaling service" : undefined;
            if (lost !== undefined) {
                this.setup.logger.warn(`Lost the connection to ${lost}, publishing the session again.`);
                await this.create();
                return;
            }
            const members = await this.put(this.session, status, credentials);
            this.updateFailures = 0;
            await this.checkMembers(members, credentials);
        } catch (error) {
            this.updateFailures++;
            if (this.updateFailures >= SessionPublisher.MAX_UPDATE_FAILURES) {
                this.setup.logger.error(`Updating the session failed ${this.updateFailures} times, publishing it again`, error);
                await this.create();
            } else {
                this.setup.logger.warn("Couldn't update the session", error);
            }
        }
    }

    /** Someone joined or left: give new members a nonce. */
    private async syncMembers(): Promise<void> {
        const session = this.session;
        if (session === undefined || this.stopped) {
            return;
        }
        try {
            const credentials = await this.getCredentials();
            let members = await this.setup.directory.getMembers(session.id, credentials.getXboxLiveHeader());
            if (this.nonces.sync(members, session.xuid) && this.session === session) {
                members = await this.put(session, this.requireStatus(), credentials);
            }
            await this.checkMembers(members, credentials);
        } catch (error) {
            this.setup.logger.warn("Couldn't update the session's members", error);
        }
    }

    /** Reports the members, and moves to a fresh session before this one fills up (closing the old one later). */
    private async checkMembers(members: readonly string[], credentials: Credentials): Promise<void> {
        const session = this.session;
        const guests = members.filter((xuid) => xuid !== credentials.profile.xuid);
        for (const listener of this.memberListeners) {
            listener(guests);
        }
        if (session === undefined || members.length < SessionPublisher.ROTATE_MEMBER_COUNT) {
            return;
        }
        const next = session.withId(this.setup.random.nextUuid(), this.setup.random.nextUuid());
        this.nonces.clear();
        try {
            await this.put(next, this.requireStatus(), credentials);
            await this.setup.directory.createHandle(next.id, credentials.getXboxLiveHeader());
        } catch (error) {
            this.setup.logger.error("Couldn't move to a new session", error);
            await this.create();
            return;
        }
        this.session = next;
        this.setup.logger.info(`Moved to a new session; the old one had ${members.length} members.`);
        this.setup.scheduler.timeout(() => void this.queue.run(() => this.close(session.id)), SessionPublisher.ROTATE_GRACE_MS);
    }

    private async close(sessionId: string): Promise<void> {
        try {
            const credentials = await this.getCredentials();
            await this.setup.directory.closeSession(sessionId, credentials.getXboxLiveHeader());
        } catch (error) {
            this.setup.logger.warn("Couldn't close the old session", error);
        }
    }

    private onConnectionLost(service: string): void {
        if (this.session === undefined || this.stopped) {
            return;
        }
        this.setup.logger.warn(`Lost the connection to ${service}, publishing the session again.`);
        this.session = undefined;
        void this.queue.run(() => this.create());
    }

    private put(session: LobbySession, status: ServerStatus, credentials: Credentials): Promise<string[]> {
        const body = session.createBody(status, credentials.profile.gamertag, this.nonces.toJSON());
        return this.setup.directory.putSession(session.id, body, credentials.getXboxLiveHeader());
    }

    private getCredentials(): Promise<Credentials> {
        return this.setup.credentials.getCredentials(this.requireStatus().version);
    }

    private requireStatus(): ServerStatus {
        if (this.status === undefined) {
            throw new Error("The server hasn't been pinged yet");
        }
        return this.status;
    }
}
