import { JsonReader } from "../../util/JsonReader.ts";

/** A Microsoft account OAuth token. */
export class MsaToken {
    constructor(
        readonly accessToken: string,
        readonly refreshToken: string,
        /** Unix milliseconds */
        readonly expiresAt: number,
    ) {}

    toJSON(): object {
        return { accessToken: this.accessToken, refreshToken: this.refreshToken, expiresAt: this.expiresAt };
    }

    /** @throws JsonFormatError */
    static fromJSON(value: unknown): MsaToken {
        const json = JsonReader.of(value, "msa");
        return new MsaToken(json.string("accessToken"), json.string("refreshToken"), json.number("expiresAt"));
    }
}
