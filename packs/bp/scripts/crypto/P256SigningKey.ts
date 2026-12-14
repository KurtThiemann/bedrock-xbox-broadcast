import { p256 } from "@noble/curves/nist.js";
import { sha256 } from "@noble/hashes/sha2.js";

/**
 * An ECDSA P-256 key that signs with SHA-256, as Xbox Live's request signatures need.
 *
 * Signatures are deterministic (RFC 6979) and low-S, encoded as 64 bytes r || s. There is no CSPRNG in the
 * script engine (`globalThis.crypto` is undefined), so noble skips its random blinding, and keys can't be
 * generated here: they come from outside or from a secret ({@link P256SigningKey.fromSeed}).
 */
export class P256SigningKey {
    static readonly SECRET_KEY_LENGTH = 32;
    static readonly SIGNATURE_LENGTH = 64;

    /** Bytes {@link P256SigningKey.fromSeed} needs: enough that reducing them to a scalar has negligible bias. */
    static readonly SEED_LENGTH = 48;

    private readonly secretKey: Uint8Array;
    private publicKey?: Uint8Array;

    /** @throws Error if `secretKey` isn't a valid P-256 secret key */
    constructor(secretKey: Uint8Array) {
        if (!p256.utils.isValidSecretKey(secretKey)) {
            throw new Error(`Invalid P-256 secret key (${secretKey.length} bytes)`);
        }
        this.secretKey = Uint8Array.from(secretKey);
    }

    /**
     * Derives a key from 48 secret bytes, e.g. HKDF output: the seed taken as a number, modulo n - 1, plus 1
     * (noble's `randomSecretKey`).
     *
     * @throws Error unless the seed has {@link P256SigningKey.SEED_LENGTH} bytes
     */
    static fromSeed(seed: Uint8Array): P256SigningKey {
        if (seed.length !== P256SigningKey.SEED_LENGTH) {
            throw new Error(`Expected a ${P256SigningKey.SEED_LENGTH}-byte seed, got ${seed.length}`);
        }
        return new P256SigningKey(p256.utils.randomSecretKey(seed));
    }

    /**
     * The public key: uncompressed is 65 bytes (0x04 || x || y), compressed 33 bytes. The first call is the
     * slowest, as noble builds its table for the base point then.
     */
    getPublicKey(compressed = false): Uint8Array {
        if (compressed) {
            return p256.getPublicKey(this.secretKey, true);
        }
        this.publicKey ??= p256.getPublicKey(this.secretKey, false);
        return Uint8Array.from(this.publicKey);
    }

    /** Signs SHA-256 of `message`. */
    sign(message: Uint8Array): Uint8Array {
        return this.signDigest(sha256(message));
    }

    /** Signs an already computed SHA-256 digest, for example one hashed incrementally. */
    signDigest(digest: Uint8Array): Uint8Array {
        return p256.sign(digest, this.secretKey, { prehash: false });
    }

    /** Whether `signature` is this key's signature of SHA-256 of `message`. */
    verify(signature: Uint8Array, message: Uint8Array): boolean {
        return p256.verify(signature, sha256(message), this.getPublicKey(), { prehash: false });
    }
}
