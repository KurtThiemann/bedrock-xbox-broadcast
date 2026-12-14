/** UTF-8 encoding, since the engine has no `TextEncoder`/`TextDecoder`. */
export class Utf8 {
    private static readonly REPLACEMENT = 0xfffd;

    /** Encodes a string. Lone surrogates become U+FFFD, like `TextEncoder`. */
    static encode(text: string): Uint8Array {
        const out: number[] = [];
        for (let i = 0; i < text.length; i++) {
            let code = text.charCodeAt(i);
            if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
                const low = text.charCodeAt(i + 1);
                if (low >= 0xdc00 && low <= 0xdfff) {
                    code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
                    i++;
                }
            }
            if (code >= 0xd800 && code <= 0xdfff) {
                code = Utf8.REPLACEMENT;
            }
            if (code < 0x80) {
                out.push(code);
            } else if (code < 0x800) {
                out.push(0xc0 | (code >> 6), 0x80 | (code & 0x3f));
            } else if (code < 0x10000) {
                out.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
            } else {
                out.push(0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f));
            }
        }
        return Uint8Array.from(out);
    }

    /** Decodes bytes. Each byte that starts no valid sequence becomes U+FFFD. */
    static decode(bytes: Uint8Array): string {
        const codes: number[] = [];
        let i = 0;
        while (i < bytes.length) {
            const first = bytes[i] as number;
            let length: number;
            let code: number;
            let min: number;
            if (first < 0x80) {
                codes.push(first);
                i++;
                continue;
            } else if (first >= 0xc2 && first <= 0xdf) {
                length = 2; code = first & 0x1f; min = 0x80;
            } else if (first >= 0xe0 && first <= 0xef) {
                length = 3; code = first & 0x0f; min = 0x800;
            } else if (first >= 0xf0 && first <= 0xf4) {
                length = 4; code = first & 0x07; min = 0x10000;
            } else {
                codes.push(Utf8.REPLACEMENT);
                i++;
                continue;
            }
            let valid = i + length <= bytes.length;
            for (let j = 1; valid && j < length; j++) {
                const next = bytes[i + j] as number;
                if ((next & 0xc0) !== 0x80) {
                    valid = false;
                } else {
                    code = (code << 6) | (next & 0x3f);
                }
            }
            if (!valid || code < min || code > 0x10ffff || (code >= 0xd800 && code <= 0xdfff)) {
                codes.push(Utf8.REPLACEMENT);
                i++;
                continue;
            }
            codes.push(code);
            i += length;
        }
        let out = "";
        // In slices: String.fromCodePoint with a huge argument list can overflow the stack
        for (let start = 0; start < codes.length; start += 4096) {
            out += String.fromCodePoint(...codes.slice(start, start + 4096));
        }
        return out;
    }
}
