import type { Credentials } from "../auth/Credentials.ts";
import type { Logger } from "../util/Logger.ts";
import type { ScheduledTask } from "../util/ScheduledTask.ts";
import type { Scheduler } from "../util/Scheduler.ts";
import type { FriendClient } from "./FriendClient.ts";
import type { FriendManager } from "./FriendManager.ts";
import type { PlayerHistory } from "./PlayerHistory.ts";

/**
 * Removes friends who haven't been in the session for a number of days, so the list (at most 1000) keeps room for
 * new players. Friends without a record count from the first check.
 */
export class FriendExpiry {
    static readonly CHECK_INTERVAL_MS = 30 * 60_000;
    static readonly DAY_MS = 86_400_000;

    private task?: ScheduledTask;
    /** The check in progress */
    private current?: Promise<void>;

    constructor(
        private readonly client: FriendClient,
        private readonly friends: FriendManager,
        private readonly history: PlayerHistory,
        private readonly scheduler: Scheduler,
        private readonly credentials: () => Promise<Credentials>,
        private readonly logger: Logger,
        /** `friend-expiry-days` */
        private readonly days: number,
    ) {}

    /** Checks now and every 30 minutes. */
    start(): void {
        void this.check();
        this.task = this.scheduler.interval(() => void this.check(), FriendExpiry.CHECK_INTERVAL_MS);
    }

    stop(): void {
        this.task?.cancel();
    }

    /** Queues the removal of expired friends. A check already in progress is not started again. */
    check(): Promise<void> {
        this.current ??= this.run().finally(() => (this.current = undefined));
        return this.current;
    }

    /** Resolves when no check is running, for tests. */
    async idle(): Promise<void> {
        await this.current;
    }

    private async run(): Promise<void> {
        try {
            const credentials = await this.credentials();
            const friends = await this.client.getFriends(credentials.getXboxLiveHeader());
            const now = this.scheduler.now();
            const unknown: string[] = [];
            for (const friend of friends) {
                if (this.friends.isPending(friend.xuid) || friend.xuid === credentials.profile.xuid) {
                    continue;
                }
                const last = this.history.getLastSeen(friend.xuid);
                if (last === undefined) {
                    unknown.push(friend.xuid);
                } else if (now - last >= this.days * FriendExpiry.DAY_MS) {
                    this.friends.remove(friend, `not seen for ${this.days} days`);
                }
            }
            this.history.markSeen(unknown, now);
        } catch (error) {
            this.logger.warn("Couldn't check friends for expiry", error);
        }
    }
}
