import { Jwt } from "../../util/Jwt.ts";
import { JsonReader } from "../../util/JsonReader.ts";

/** A Minecraft services session: the `MCToken` authorization header and what's in it. */
export class MinecraftSession {
    constructor(
        /** The whole header value, `MCToken eyJ…` */
        readonly authorizationHeader: string,
        /** Unix milliseconds */
        readonly expiresAt: number,
    ) {}

    /** The `pmid` claim, which sessions advertise as `PmsgId` so signaling messages reach us. */
    getPmid(): string {
        return Jwt.parse(this.authorizationHeader).getStringClaim("pmid");
    }

    toJSON(): object {
        return { authorizationHeader: this.authorizationHeader, expiresAt: this.expiresAt };
    }

    /** @throws JsonFormatError */
    static fromJSON(value: unknown): MinecraftSession {
        const json = JsonReader.of(value, "minecraft");
        return new MinecraftSession(json.string("authorizationHeader"), json.number("expiresAt"));
    }
}
