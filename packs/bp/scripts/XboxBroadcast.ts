import { world } from "@minecraft/server";
import { AuthFactory } from "./auth/AuthFactory.ts";
import type { AuthManager } from "./auth/AuthManager.ts";
import { ConsoleLoginPrompt } from "./auth/msa/ConsoleLoginPrompt.ts";
import type { BroadcastConfig } from "./config/BroadcastConfig.ts";
import { ConfigError } from "./config/ConfigError.ts";
import { SecretKeys } from "./crypto/SecretKeys.ts";
import { FriendClient } from "./friends/FriendClient.ts";
import { FriendExpiry } from "./friends/FriendExpiry.ts";
import { FriendManager } from "./friends/FriendManager.ts";
import { PlayerHistory } from "./friends/PlayerHistory.ts";
import type { HttpTransport } from "./net/HttpTransport.ts";
import type { WebSocketTransport } from "./net/WebSocketTransport.ts";
import type { RemoteTarget } from "./remote/RemoteTarget.ts";
import type { ServerPinger } from "./remote/ServerPinger.ts";
import { LobbySession } from "./session/LobbySession.ts";
import { PresenceClient } from "./session/PresenceClient.ts";
import { RtaClient } from "./session/RtaClient.ts";
import { SessionDirectoryClient } from "./session/SessionDirectoryClient.ts";
import { SessionPublisher } from "./session/SessionPublisher.ts";
import { JoinRelay } from "./signaling/JoinRelay.ts";
import { SignalingClient } from "./signaling/SignalingClient.ts";
import { EncryptedStateStore } from "./storage/EncryptedStateStore.ts";
import type { PropertyStorage } from "./storage/PropertyStorage.ts";
import { Logger } from "./util/Logger.ts";
import type { Scheduler } from "./util/Scheduler.ts";

/** The settings, read and checked at startup. */
interface Settings {
    secret: string;
    target: RemoteTarget;
    updateInterval: number;
    autoFriend: boolean;
    friendExpiryDays: number | undefined;
}

/**
 * The addon: signs the account in, publishes this server as a session its friends see, relays their joins to the
 * server, and accepts friend requests.
 */
export class XboxBroadcast {
    static readonly LOG_PREFIX = "[xbox-broadcast]";

    private readonly logger = new Logger(XboxBroadcast.LOG_PREFIX);

    constructor(
        private readonly config: BroadcastConfig,
        private readonly pinger: ServerPinger,
        private readonly transport: HttpTransport,
        private readonly webSockets: WebSocketTransport,
        private readonly scheduler: Scheduler,
        private readonly storage: PropertyStorage,
    ) {}

    /** Call once from the entry point. */
    start(): void {
        // The signaling endpoint only answers, and dynamic properties only work, once the world has loaded
        world.afterEvents.worldLoad.subscribe(() => {
            void this.run();
        });
    }

    private async run(): Promise<void> {
        let settings: Settings;
        try {
            settings = this.readSettings();
        } catch (error) {
            if (error instanceof ConfigError) {
                this.logger.warn(`Not broadcasting: ${error.message}`);
                return;
            }
            throw error;
        }
        try {
            const keys = new SecretKeys(settings.secret);
            const random = keys.createRandom(this.scheduler.now());
            const store = new EncryptedStateStore(this.storage, keys.getStorageKey(), random);
            const auth = this.createAuth(keys, store);
            const target = settings.target;
            const status = await this.pinger.ping(target);
            this.logger.info(`${this.pinger.getJoinUrl(target)}: ${status}`);
            const credentials = await auth.getCredentials(status.version);
            this.logger.info(`Signed in as ${credentials.profile.gamertag} (XUID ${credentials.profile.xuid}).`);
            const getCredentials = () => auth.getCredentials(status.version);

            const netherNetId = LobbySession.createNetherNetId(random);
            const signaling = new SignalingClient(this.webSockets, this.scheduler, random);
            const joinUrl = () => this.pinger.getJoinUrl(target);
            const relay = new JoinRelay(this.transport, signaling, this.scheduler, joinUrl, String(netherNetId), this.logger);
            signaling.onSignal((from, signal) => relay.handle(from, signal));

            const history = new PlayerHistory(store, this.logger);
            const friendClient = new FriendClient(this.transport);
            const friends = new FriendManager(friendClient, this.scheduler, getCredentials, history, this.logger, settings.autoFriend);
            const rta = new RtaClient(this.webSockets, this.scheduler);
            rta.onFriendRequest(() => friends.onFriendRequest());

            const publisher = new SessionPublisher({
                directory: new SessionDirectoryClient(this.transport),
                presence: new PresenceClient(this.transport),
                rta,
                signaling,
                netherNetId,
                pinger: this.pinger,
                target,
                credentials: auth,
                scheduler: this.scheduler,
                random,
                logger: this.logger,
                updateIntervalMs: settings.updateInterval * 1000,
            });
            publisher.onMembers((xuids) => history.markSeen(xuids, this.scheduler.now()));
            await publisher.start();
            friends.start();
            if (settings.friendExpiryDays !== undefined) {
                this.logger.info(`Friends who haven't joined for ${settings.friendExpiryDays} days are removed.`);
                new FriendExpiry(friendClient, friends, history, this.scheduler, getCredentials, this.logger, settings.friendExpiryDays).start();
            }
        } catch (error) {
            this.logger.error("Not broadcasting", error);
        }
    }

    /** Reads every setting up front, so a mistake shows at startup. */
    private readSettings(): Settings {
        return {
            secret: this.config.getSecret(),
            target: this.config.getRemoteTarget(),
            updateInterval: this.config.getUpdateInterval(),
            autoFriend: this.config.getAutoFriend(),
            friendExpiryDays: this.config.getFriendExpiryDays(),
        };
    }

    private createAuth(keys: SecretKeys, store: EncryptedStateStore): AuthManager {
        return AuthFactory.create({
            transport: this.transport,
            scheduler: this.scheduler,
            store,
            deviceKey: keys.getDeviceKey(),
            deviceId: keys.getDeviceId(),
            prompt: new ConsoleLoginPrompt(XboxBroadcast.LOG_PREFIX),
            onLoadError: (error) => this.logger.warn("Stored sign-in can't be read, signing in again", error),
        });
    }
}
