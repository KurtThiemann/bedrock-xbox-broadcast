/** Base64 (RFC 4648), since the engine has no `atob`/`btoa`. */
export class Base64 {
    private static readonly STANDARD = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    private static readonly URL_SAFE = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    /** Character code → 6-bit value, for both alphabets; -1 for anything else. */
    private static readonly VALUES = Base64.buildValues();

    /** Standard alphabet with `=` padding. */
    static encode(bytes: Uint8Array): string {
        return Base64.encodeWith(bytes, Base64.STANDARD, true);
    }

    /** URL-safe alphabet without padding, as in JWTs and JWKs. */
    static encodeUrl(bytes: Uint8Array): string {
        return Base64.encodeWith(bytes, Base64.URL_SAFE, false);
    }

    /**
     * Decodes either alphabet, with or without padding.
     *
     * @throws Error if `text` isn't valid Base64
     */
    static decode(text: string): Uint8Array {
        const unpadded = text.replace(/={1,2}$/, "");
        if (unpadded.length % 4 === 1 || (unpadded.length !== text.length && text.length % 4 !== 0)) {
            throw new Error("Invalid Base64 length");
        }
        const out = new Uint8Array(Math.floor((unpadded.length * 3) / 4));
        let buffer = 0;
        let bits = 0;
        let index = 0;
        for (let i = 0; i < unpadded.length; i++) {
            const value = Base64.VALUES[unpadded.charCodeAt(i)] ?? -1;
            if (value < 0) {
                throw new Error(`Invalid Base64 character at ${i}`);
            }
            buffer = (buffer << 6) | value;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                out[index++] = (buffer >> bits) & 0xff;
            }
        }
        return out;
    }

    private static encodeWith(bytes: Uint8Array, alphabet: string, pad: boolean): string {
        let out = "";
        for (let i = 0; i < bytes.length; i += 3) {
            const a = bytes[i] as number;
            const b = bytes[i + 1];
            const c = bytes[i + 2];
            const chunk = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
            out += alphabet[(chunk >> 18) & 63]! + alphabet[(chunk >> 12) & 63]!;
            out += b === undefined ? (pad ? "=" : "") : alphabet[(chunk >> 6) & 63]!;
            out += c === undefined ? (pad ? "=" : "") : alphabet[chunk & 63]!;
        }
        return out;
    }

    private static buildValues(): Int8Array {
        const values = new Int8Array(128).fill(-1);
        for (let i = 0; i < 64; i++) {
            values[Base64.STANDARD.charCodeAt(i)] = i;
            values[Base64.URL_SAFE.charCodeAt(i)] = i;
        }
        return values;
    }
}
