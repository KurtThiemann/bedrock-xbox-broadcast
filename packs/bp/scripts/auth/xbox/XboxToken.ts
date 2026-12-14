import { JsonReader } from "../../util/JsonReader.ts";

/** A device, user or title token from Xbox Live's authentication services. */
export class XboxToken {
    constructor(
        readonly token: string,
        /** Unix milliseconds */
        readonly expiresAt: number,
    ) {}

    toJSON(): object {
        return { token: this.token, expiresAt: this.expiresAt };
    }

    /** @throws JsonFormatError */
    static fromJSON(value: unknown): XboxToken {
        const json = JsonReader.of(value, "token");
        return new XboxToken(json.string("token"), json.number("expiresAt"));
    }

    /** From a service response: `Token` and `NotAfter`. */
    static fromResponse(json: JsonReader): XboxToken {
        return new XboxToken(json.string("Token"), json.isoTime("NotAfter"));
    }
}
