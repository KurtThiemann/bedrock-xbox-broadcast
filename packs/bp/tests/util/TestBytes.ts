/** Byte arrays for tests. */
export class TestBytes {
    /** Deterministic filler bytes. */
    static filler(length: number, seed: number): Uint8Array {
        const bytes = new Uint8Array(length);
        for (let i = 0; i < length; i++) {
            bytes[i] = (i * 31 + seed) & 0xff;
        }
        return bytes;
    }
}
