import { Hex } from "./Hex.ts";

/** UUID formatting. */
export class Uuid {
    /**
     * Formats 16 bytes as a version 4 UUID (`xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx`, lowercase), setting the
     * version and variant bits. The bytes should be random or derived from a secret.
     *
     * @throws RangeError unless there are 16 bytes
     */
    static fromBytes(bytes: Uint8Array): string {
        if (bytes.length !== 16) {
            throw new RangeError(`A UUID needs 16 bytes, got ${bytes.length}`);
        }
        const b = Uint8Array.from(bytes);
        b[6] = ((b[6] as number) & 0x0f) | 0x40;
        b[8] = ((b[8] as number) & 0x3f) | 0x80;
        const hex = Hex.encode(b);
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
}
