import { hkdf } from "@noble/hashes/hkdf.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { Utf8 } from "../util/Utf8.ts";
import { Uuid } from "../util/Uuid.ts";
import { DeterministicRandom } from "./DeterministicRandom.ts";
import { P256SigningKey } from "./P256SigningKey.ts";

/**
 * Everything derived from the `broadcast-secret` variable, with HKDF-SHA256 and one label per use.
 *
 * Changing a label or the derivation changes the device key, which signs every server out: bump the label's version
 * only on purpose.
 */
export class SecretKeys {
    static readonly DEVICE_KEY_LABEL = "xbox-broadcast/device-key/v1";
    static readonly DEVICE_ID_LABEL = "xbox-broadcast/device-id/v1";
    static readonly STORAGE_KEY_LABEL = "xbox-broadcast/storage-key/v1";
    static readonly RANDOM_LABEL = "xbox-broadcast/random/v1";

    private readonly secret: Uint8Array;
    private deviceKey?: P256SigningKey;

    /** @param secret The configured secret; see {@link BroadcastConfig.getSecret} */
    constructor(secret: string) {
        this.secret = Utf8.encode(secret);
    }

    /** The proof key for Xbox device tokens and signed requests. The same for the same secret. */
    getDeviceKey(): P256SigningKey {
        this.deviceKey ??= P256SigningKey.fromSeed(this.derive(SecretKeys.DEVICE_KEY_LABEL, P256SigningKey.SEED_LENGTH));
        return this.deviceKey;
    }

    /** The device ID for Xbox device tokens, a version 4 UUID. */
    getDeviceId(): string {
        return Uuid.fromBytes(this.derive(SecretKeys.DEVICE_ID_LABEL, 16));
    }

    /** The AES-256 key for {@link EncryptedStateStore}. */
    getStorageKey(): Uint8Array {
        return this.derive(SecretKeys.STORAGE_KEY_LABEL, 32);
    }

    /**
     * A random generator for this run. Its output depends on the secret and on `startTime`, so runs that start at
     * different milliseconds get different session IDs and nonces.
     *
     * @param startTime When this run started, as from `Date.now()`
     */
    createRandom(startTime: number): DeterministicRandom {
        const personalization = new Uint8Array(8);
        new DataView(personalization.buffer).setFloat64(0, startTime);
        return new DeterministicRandom(this.derive(SecretKeys.RANDOM_LABEL, 32), personalization);
    }

    private derive(label: string, length: number): Uint8Array {
        return hkdf(sha256, this.secret, undefined, Utf8.encode(label), length);
    }
}
