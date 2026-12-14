import { JsonFormatError } from "../../util/JsonFormatError.ts";
import { JsonReader } from "../../util/JsonReader.ts";

/** An XSTS token for one relying party, with the user hash it goes with. */
export class XstsToken {
    constructor(
        readonly token: string,
        /** Unix milliseconds */
        readonly expiresAt: number,
        readonly userHash: string,
    ) {}

    /** `XBL3.0 x=<user hash>;<token>`, for `Authorization` headers and PlayFab. */
    getAuthorizationHeader(): string {
        return `XBL3.0 x=${this.userHash};${this.token}`;
    }

    toJSON(): object {
        return { token: this.token, expiresAt: this.expiresAt, userHash: this.userHash };
    }

    /** @throws JsonFormatError */
    static fromJSON(value: unknown): XstsToken {
        const json = JsonReader.of(value, "xsts");
        return new XstsToken(json.string("token"), json.number("expiresAt"), json.string("userHash"));
    }

    /** From a service response: `Token`, `NotAfter` and `DisplayClaims.xui[0].uhs`. */
    static fromResponse(json: JsonReader): XstsToken {
        const user = json.object("DisplayClaims").objects("xui")[0];
        if (!user) {
            throw new JsonFormatError("The XSTS response has no user claims");
        }
        return new XstsToken(json.string("Token"), json.isoTime("NotAfter"), user.string("uhs"));
    }
}
