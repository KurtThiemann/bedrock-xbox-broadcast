import type { DeterministicRandom } from "../crypto/DeterministicRandom.ts";
import { Hex } from "../util/Hex.ts";

/**
 * A random nonce for every other member of the session, advertised in the session's `nonces` property. Members keep
 * theirs while they stay; members who left lose it.
 */
export class MemberNonces {
    private readonly nonces = new Map<string, string>();

    constructor(private readonly random: DeterministicRandom) {}

    /**
     * Matches the nonces to the session's members.
     *
     * @param members XUIDs of everyone in the session
     * @param ownXuid The broadcasting account, which gets none
     * @returns Whether anything changed
     */
    sync(members: readonly string[], ownXuid: string): boolean {
        const wanted = new Set(members.filter((xuid) => xuid !== ownXuid));
        let changed = false;
        for (const xuid of [...this.nonces.keys()]) {
            if (!wanted.has(xuid)) {
                this.nonces.delete(xuid);
                changed = true;
            }
        }
        for (const xuid of wanted) {
            if (!this.nonces.has(xuid)) {
                this.nonces.set(xuid, Hex.encode(this.random.nextBytes(8)));
                changed = true;
            }
        }
        return changed;
    }

    clear(): void {
        this.nonces.clear();
    }

    /** XUID to nonce, as the session property wants it. */
    toJSON(): Record<string, string> {
        return Object.fromEntries(this.nonces);
    }
}
