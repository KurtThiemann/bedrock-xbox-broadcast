import { Base64 } from "./Base64.ts";
import { JwtFormatError } from "./JwtFormatError.ts";
import { Utf8 } from "./Utf8.ts";

/** A decoded JWT. The signature is not checked: we only read claims from tokens issued to us. */
export class Jwt {
    private constructor(
        readonly header: Readonly<Record<string, unknown>>,
        readonly payload: Readonly<Record<string, unknown>>,
    ) {}

    /**
     * Decodes `header.payload.signature`. A scheme in front (`MCToken eyJ…`) is skipped.
     *
     * @throws JwtFormatError if it isn't a JWT
     */
    static parse(token: string): Jwt {
        const jwt = token.trim().split(" ").pop() ?? "";
        const parts = jwt.split(".");
        if (parts.length !== 3) {
            throw new JwtFormatError(`Expected 3 parts in the token, got ${parts.length}`);
        }
        return new Jwt(Jwt.decodePart(parts[0] as string, "header"), Jwt.decodePart(parts[1] as string, "payload"));
    }

    /** @throws JwtFormatError if the claim is missing or not a string */
    getStringClaim(name: string): string {
        const value = this.payload[name];
        if (typeof value !== "string") {
            throw new JwtFormatError(`Claim ${name} is ${value === undefined ? "missing" : "not a string"}`);
        }
        return value;
    }

    /** The `exp` claim as a Unix time in milliseconds, or undefined when the token has none. */
    getExpiry(): number | undefined {
        const exp = this.payload.exp;
        return typeof exp === "number" ? exp * 1000 : undefined;
    }

    private static decodePart(part: string, what: string): Record<string, unknown> {
        let value: unknown;
        try {
            value = JSON.parse(Utf8.decode(Base64.decode(part)));
        } catch (error) {
            throw new JwtFormatError(`The token's ${what} isn't Base64 JSON: ${error instanceof Error ? error.message : String(error)}`);
        }
        if (typeof value !== "object" || value === null || Array.isArray(value)) {
            throw new JwtFormatError(`The token's ${what} isn't a JSON object`);
        }
        return value as Record<string, unknown>;
    }
}
