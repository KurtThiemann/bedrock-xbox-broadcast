import type { Credentials } from "../auth/Credentials.ts";
import type { Logger } from "../util/Logger.ts";
import type { ScheduledTask } from "../util/ScheduledTask.ts";
import type { Scheduler } from "../util/Scheduler.ts";
import { SerialQueue } from "../util/SerialQueue.ts";
import type { FriendClient } from "./FriendClient.ts";
import type { FriendOutcome } from "./FriendOutcome.ts";
import { Person } from "./Person.ts";
import type { PlayerHistory } from "./PlayerHistory.ts";

/**
 * Accepts friend requests, so players can see the session, and removes friends when asked. Changes go out one at a
 * time; a rate limit pauses them for as long as Xbox Live says.
 */
export class FriendManager {
    /** How often to look for friend requests besides the RTA events. */
    static readonly CHECK_INTERVAL_MS = 60_000;

    private readonly queue = new SerialQueue();
    private readonly toAdd = new Map<string, Person>();
    private readonly toRemove = new Map<string, { person: Person; reason: string }>();
    private checkTask?: ScheduledTask;
    private retryTask?: ScheduledTask;
    private pausedUntil = 0;
    private listFull = false;
    private stopped = false;

    constructor(
        private readonly client: FriendClient,
        private readonly scheduler: Scheduler,
        private readonly credentials: () => Promise<Credentials>,
        private readonly history: PlayerHistory,
        private readonly logger: Logger,
        /** Whether to accept friend requests (`auto-friend`) */
        private readonly autoAccept: boolean,
    ) {}

    /** Accepts requests that came in while offline, then keeps checking. */
    start(): void {
        if (!this.autoAccept) {
            return;
        }
        this.onFriendRequest();
        this.checkTask = this.scheduler.interval(() => this.onFriendRequest(), FriendManager.CHECK_INTERVAL_MS);
    }

    stop(): void {
        this.stopped = true;
        this.checkTask?.cancel();
        this.retryTask?.cancel();
    }

    /** Someone sent a friend request (an RTA event). */
    onFriendRequest(): void {
        if (this.autoAccept && !this.stopped) {
            void this.queue.run(() => this.checkRequests());
        }
    }

    /** Removes a friend, after the changes already waiting. */
    remove(person: Person, reason: string): void {
        this.toAdd.delete(person.xuid);
        this.toRemove.set(person.xuid, { person, reason });
        void this.queue.run(() => this.process());
    }

    /** Whether a change for this player is waiting. */
    isPending(xuid: string): boolean {
        return this.toAdd.has(xuid) || this.toRemove.has(xuid);
    }

    /** Resolves when no work is queued, for tests. */
    idle(): Promise<void> {
        return this.queue.idle();
    }

    private async checkRequests(): Promise<void> {
        if (this.listFull || this.stopped) {
            return;
        }
        try {
            const credentials = await this.credentials();
            const requests = await this.client.getFriendRequests(credentials.getXboxLiveHeader());
            for (const person of requests) {
                if (!Person.isGuest(person.xuid) && !this.toRemove.has(person.xuid)) {
                    this.toAdd.set(person.xuid, person);
                }
            }
        } catch (error) {
            this.logger.warn("Couldn't read the friend requests", error);
            return;
        }
        await this.process();
    }

    /** Sends the waiting changes, one at a time, until done or rate limited. */
    private async process(): Promise<void> {
        if (this.stopped || this.scheduler.now() < this.pausedUntil || (this.toAdd.size === 0 && this.toRemove.size === 0)) {
            return;
        }
        let header: string;
        try {
            header = (await this.credentials()).getXboxLiveHeader();
        } catch (error) {
            this.logger.warn("Couldn't update friends", error);
            return;
        }
        for (const person of [...this.toAdd.values()]) {
            if (!this.toAdd.has(person.xuid)) {
                continue;
            }
            const outcome = await this.send(() => this.client.add(person.xuid, header), `add ${person}`);
            if (outcome === undefined || !(await this.afterAdd(person, outcome, header))) {
                return;
            }
        }
        for (const { person, reason } of [...this.toRemove.values()]) {
            if (!this.toRemove.has(person.xuid)) {
                continue;
            }
            const outcome = await this.send(() => this.client.remove(person.xuid, header), `remove ${person}`);
            if (outcome === undefined || !this.afterRemove(person, reason, outcome)) {
                return;
            }
        }
    }

    /** @returns Whether to go on with the next change */
    private async afterAdd(person: Person, outcome: FriendOutcome, header: string): Promise<boolean> {
        switch (outcome.kind) {
            case "done":
                this.toAdd.delete(person.xuid);
                // Expiry counts from when they became a friend
                this.history.markSeen([person.xuid], this.scheduler.now());
                this.logger.info(`Accepted the friend request of ${person}.`);
                return true;
            case "requested":
                this.toAdd.delete(person.xuid);
                this.logger.info(`Sent a friend request to ${person}.`);
                return true;
            case "rate-limited":
                this.pause(outcome.retryAfterSeconds);
                return false;
            case "refused":
                this.toAdd.delete(person.xuid);
                this.logger.warn(`Can't add ${person} as a friend: their account doesn't allow it (code ${outcome.code}). Declining the request.`);
                // Declined, so it isn't tried again on every check
                await this.send(() => this.client.remove(person.xuid, header), `decline ${person}`);
                return true;
            case "list-full":
                this.listFull = true;
                this.toAdd.clear();
                this.logger.error("The friends list is full (1000), so no more friend requests can be accepted.");
                return false;
            case "failed":
                // Still a pending request, so the next check tries again
                this.toAdd.delete(person.xuid);
                this.logger.warn(`Couldn't add ${person} as a friend: ${outcome.message}`);
                return true;
        }
    }

    private afterRemove(person: Person, reason: string, outcome: FriendOutcome): boolean {
        switch (outcome.kind) {
            case "done":
                this.toRemove.delete(person.xuid);
                this.history.forget(person.xuid);
                this.listFull = false;
                this.logger.info(`Removed ${person} as a friend: ${reason}.`);
                return true;
            case "rate-limited":
                this.pause(outcome.retryAfterSeconds);
                return false;
            default:
                this.toRemove.delete(person.xuid);
                this.logger.warn(`Couldn't remove ${person} as a friend: ${outcome.kind === "failed" ? outcome.message : outcome.kind}`);
                return true;
        }
    }

    /** @returns undefined if the request didn't get through; the change stays queued */
    private async send(request: () => Promise<FriendOutcome>, what: string): Promise<FriendOutcome | undefined> {
        try {
            return await request();
        } catch (error) {
            this.logger.warn(`Couldn't ${what} as a friend`, error);
            return undefined;
        }
    }

    private pause(seconds: number): void {
        this.pausedUntil = this.scheduler.now() + seconds * 1000;
        this.logger.warn(`Xbox Live limits friend changes, waiting ${seconds} s.`);
        this.retryTask?.cancel();
        this.retryTask = this.scheduler.timeout(() => void this.queue.run(() => this.process()), seconds * 1000);
    }
}
