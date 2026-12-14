/** An Xbox account on a friends list or friend request. */
export class Person {
    constructor(
        readonly xuid: string,
        readonly gamertag: string,
    ) {}

    /**
     * Whether the XUID belongs to a guest (split-screen) account, which can't be friended: its XUID is in
     * [2^52, 2^53). Numbers below 2^53 are exact, and larger XUIDs round to at least 2^53, so `Number` is enough.
     */
    static isGuest(xuid: string): boolean {
        if (!/^\d+$/.test(xuid)) {
            return false;
        }
        const value = Number(xuid);
        return value >= 2 ** 52 && value < 2 ** 53;
    }

    toString(): string {
        return `${this.gamertag} (${this.xuid})`;
    }
}
