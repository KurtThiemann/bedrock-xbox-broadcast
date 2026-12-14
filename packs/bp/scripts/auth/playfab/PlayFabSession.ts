import { JsonReader } from "../../util/JsonReader.ts";

/** A PlayFab login of the Minecraft title. */
export class PlayFabSession {
    constructor(
        readonly sessionTicket: string,
        readonly playFabId: string,
        /** Unix milliseconds: when the entity token expires */
        readonly expiresAt: number,
    ) {}

    toJSON(): object {
        return { sessionTicket: this.sessionTicket, playFabId: this.playFabId, expiresAt: this.expiresAt };
    }

    /** @throws JsonFormatError */
    static fromJSON(value: unknown): PlayFabSession {
        const json = JsonReader.of(value, "playfab");
        return new PlayFabSession(json.string("sessionTicket"), json.string("playFabId"), json.number("expiresAt"));
    }
}
