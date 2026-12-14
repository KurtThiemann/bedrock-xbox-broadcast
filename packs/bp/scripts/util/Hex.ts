/** Lowercase hex encoding. Works on plain numbers: BigInt conversion isn't trustworthy in the engine. */
export class Hex {
    static encode(bytes: ArrayLike<number>): string {
        let out = "";
        for (let i = 0; i < bytes.length; i++) {
            out += (bytes[i] as number).toString(16).padStart(2, "0");
        }
        return out;
    }

    /** @throws Error if `hex` has an odd length or a non-hex character */
    static decode(hex: string): Uint8Array {
        if (hex.length % 2 !== 0 || /[^0-9a-f]/i.test(hex)) {
            throw new Error(`Invalid hex: ${hex}`);
        }
        const bytes = new Uint8Array(hex.length / 2);
        for (let i = 0; i < bytes.length; i++) {
            bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
        }
        return bytes;
    }
}
