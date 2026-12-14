import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { Bytes } from "../util/Bytes.ts";
import { Uuid } from "../util/Uuid.ts";

/**
 * HMAC_DRBG with SHA-256 (NIST SP 800-90A), without reseeding or additional input.
 *
 * The engine has no CSPRNG, so this stands in for one: seeded from the secret plus something that differs per run
 * (see {@link SecretKeys.createRandom}), its output is unpredictable to anyone who doesn't know the secret.
 */
export class DeterministicRandom {
    /** Most bytes one request may return, per SP 800-90A. */
    static readonly MAX_REQUEST = 7500;

    private key = new Uint8Array(32);
    private value = new Uint8Array(32).fill(1);

    /**
     * @param seedMaterial Secret entropy, e.g. 32 bytes from HKDF
     * @param personalization Data that makes this instance's output differ from others with the same seed
     */
    constructor(seedMaterial: Uint8Array, personalization: Uint8Array = new Uint8Array(0)) {
        this.update(Bytes.concat(seedMaterial, personalization));
    }

    /** @throws RangeError if `length` is negative or over {@link DeterministicRandom.MAX_REQUEST} */
    nextBytes(length: number): Uint8Array {
        if (!Number.isInteger(length) || length < 0 || length > DeterministicRandom.MAX_REQUEST) {
            throw new RangeError(`Can return 0 to ${DeterministicRandom.MAX_REQUEST} bytes, not ${length}`);
        }
        const out = new Uint8Array(length);
        for (let offset = 0; offset < length; offset += this.value.length) {
            this.value = hmac(sha256, this.key, this.value);
            out.set(this.value.subarray(0, Math.min(this.value.length, length - offset)), offset);
        }
        this.update(new Uint8Array(0));
        return out;
    }

    /** A random version 4 UUID. */
    nextUuid(): string {
        return Uuid.fromBytes(this.nextBytes(16));
    }

    private update(provided: Uint8Array): void {
        this.key = hmac(sha256, this.key, Bytes.concat(this.value, Uint8Array.of(0), provided));
        this.value = hmac(sha256, this.key, this.value);
        if (provided.length > 0) {
            this.key = hmac(sha256, this.key, Bytes.concat(this.value, Uint8Array.of(1), provided));
            this.value = hmac(sha256, this.key, this.value);
        }
    }
}
