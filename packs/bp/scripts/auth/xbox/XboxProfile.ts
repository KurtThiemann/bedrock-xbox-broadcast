import { JsonReader } from "../../util/JsonReader.ts";

/** The signed-in account's Xbox identity. */
export class XboxProfile {
    constructor(
        readonly xuid: string,
        readonly gamertag: string,
    ) {}

    toJSON(): object {
        return { xuid: this.xuid, gamertag: this.gamertag };
    }

    /** @throws JsonFormatError */
    static fromJSON(value: unknown): XboxProfile {
        const json = JsonReader.of(value, "profile");
        return new XboxProfile(json.string("xuid"), json.string("gamertag"));
    }
}
