import type { EncryptedStateStore } from "../storage/EncryptedStateStore.ts";
import type { Logger } from "../util/Logger.ts";

/** When each player was last in the session, kept encrypted in the world, for friend expiry. */
export class PlayerHistory {
    static readonly STATE_KEY = "players";
    /** A newer time is only stored once the old one is this old, so frequent updates don't rewrite the storage. */
    static readonly RESOLUTION_MS = 3_600_000;

    private seen?: Map<string, number>;

    constructor(
        private readonly store: EncryptedStateStore,
        private readonly logger: Logger,
    ) {}

    /** Unix milliseconds, or undefined if never recorded. */
    getLastSeen(xuid: string): number | undefined {
        return this.load().get(xuid);
    }

    /** Records that these players are around now. */
    markSeen(xuids: readonly string[], now: number): void {
        const seen = this.load();
        let changed = false;
        for (const xuid of xuids) {
            const last = seen.get(xuid);
            if (last === undefined || now - last >= PlayerHistory.RESOLUTION_MS) {
                seen.set(xuid, now);
                changed = true;
            }
        }
        if (changed) {
            this.save();
        }
    }

    forget(xuid: string): void {
        if (this.load().delete(xuid)) {
            this.save();
        }
    }

    private load(): Map<string, number> {
        if (this.seen === undefined) {
            this.seen = new Map();
            try {
                const stored = this.store.read(PlayerHistory.STATE_KEY);
                if (typeof stored === "object" && stored !== null && !Array.isArray(stored)) {
                    for (const [xuid, time] of Object.entries(stored)) {
                        if (typeof time === "number") {
                            this.seen.set(xuid, time);
                        }
                    }
                }
            } catch (error) {
                this.logger.warn("The player history can't be read, starting a new one", error);
            }
        }
        return this.seen;
    }

    private save(): void {
        try {
            this.store.write(PlayerHistory.STATE_KEY, Object.fromEntries(this.load()));
        } catch (error) {
            this.logger.warn("Couldn't save the player history", error);
        }
    }
}
