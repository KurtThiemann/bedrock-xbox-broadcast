import { gcmsiv } from "@noble/ciphers/aes.js";
import type { DeterministicRandom } from "../crypto/DeterministicRandom.ts";
import { Base64 } from "../util/Base64.ts";
import { Bytes } from "../util/Bytes.ts";
import { Utf8 } from "../util/Utf8.ts";
import type { PropertyStorage } from "./PropertyStorage.ts";
import { StoredStateError } from "./StoredStateError.ts";

/**
 * JSON values kept encrypted in {@link PropertyStorage}, with AES-256-GCM-SIV.
 *
 * GCM-SIV because there is no CSPRNG: nonces come from {@link DeterministicRandom}, and if one ever repeats (say
 * after a backup is restored) GCM-SIV only reveals whether two values were equal, where GCM would break.
 *
 * Layout, for key `k`:
 * - `xbox-broadcast:k` holds `1.<generation>.<chunk count>`
 * - `xbox-broadcast:k.<generation>.<i>` hold the Base64 of nonce ‖ ciphertext ‖ tag, split to fit the storage
 *
 * A write stores the chunks of a new generation first, then switches the header, then removes the old chunks, so a
 * crash in between leaves either the old value or the new one. The associated data binds the ciphertext to its key.
 */
export class EncryptedStateStore {
    static readonly PREFIX = "xbox-broadcast:";
    static readonly FORMAT = 1;
    static readonly NONCE_LENGTH = 12;
    private static readonly KEY_PATTERN = /^[a-z0-9-]{1,64}$/;

    private readonly chunkLength: number;

    /**
     * @param key 32 bytes, from {@link SecretKeys.getStorageKey}
     * @param random Source of nonces
     */
    constructor(
        private readonly storage: PropertyStorage,
        private readonly key: Uint8Array,
        private readonly random: DeterministicRandom,
    ) {
        if (key.length !== 32) {
            throw new RangeError(`Expected a 32-byte key, got ${key.length}`);
        }
        // Base64 comes in groups of 4; keep every chunk but the last a multiple of that
        this.chunkLength = Math.floor(storage.maxValueLength / 4) * 4;
    }

    /**
     * @returns The stored value, or undefined if there is none
     * @throws StoredStateError if a value is stored but can't be decrypted
     */
    read(key: string): unknown {
        const header = this.readHeader(key);
        if (!header) {
            return undefined;
        }
        let encoded = "";
        for (let i = 0; i < header.chunks; i++) {
            const chunk = this.storage.get(this.chunkName(key, header.generation, i));
            if (chunk === undefined) {
                throw new StoredStateError(key, `chunk ${i} of ${header.chunks} is missing`);
            }
            encoded += chunk;
        }
        let plaintext: Uint8Array;
        try {
            const sealed = Base64.decode(encoded);
            const nonce = sealed.subarray(0, EncryptedStateStore.NONCE_LENGTH);
            plaintext = gcmsiv(this.key, nonce, this.associatedData(key)).decrypt(sealed.subarray(EncryptedStateStore.NONCE_LENGTH));
        } catch (error) {
            throw new StoredStateError(key, "can't be decrypted (was the secret changed?)", { cause: error });
        }
        try {
            return JSON.parse(Utf8.decode(plaintext));
        } catch (error) {
            throw new StoredStateError(key, "isn't valid JSON", { cause: error });
        }
    }

    /** Stores `value` as JSON, replacing what was there. `undefined` deletes it. */
    write(key: string, value: unknown): void {
        if (value === undefined) {
            this.delete(key);
            return;
        }
        const old = this.readHeaderLenient(key);
        const json = JSON.stringify(value);
        const nonce = this.random.nextBytes(EncryptedStateStore.NONCE_LENGTH);
        const ciphertext = gcmsiv(this.key, nonce, this.associatedData(key)).encrypt(Utf8.encode(json));
        const encoded = Base64.encode(Bytes.concat(nonce, ciphertext));

        const generation = old ? old.generation + 1 : 0;
        const chunks = Math.max(1, Math.ceil(encoded.length / this.chunkLength));
        for (let i = 0; i < chunks; i++) {
            this.storage.set(this.chunkName(key, generation, i), encoded.slice(i * this.chunkLength, (i + 1) * this.chunkLength));
        }
        this.storage.set(this.headerName(key), `${EncryptedStateStore.FORMAT}.${generation}.${chunks}`);
        if (old) {
            this.removeChunks(key, old.generation, old.chunks);
        }
    }

    delete(key: string): void {
        const old = this.readHeaderLenient(key);
        this.storage.set(this.headerName(key), undefined);
        if (old) {
            this.removeChunks(key, old.generation, old.chunks);
        }
    }

    private readHeader(key: string): { generation: number; chunks: number } | undefined {
        const header = this.storage.get(this.headerName(key));
        if (header === undefined) {
            return undefined;
        }
        const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(header);
        if (!match || Number(match[1]) !== EncryptedStateStore.FORMAT || Number(match[3]) < 1) {
            throw new StoredStateError(key, `unknown header ${JSON.stringify(header)}`);
        }
        return { generation: Number(match[2]), chunks: Number(match[3]) };
    }

    /** The header, or undefined if it is missing or unreadable (when overwriting, a broken value doesn't matter). */
    private readHeaderLenient(key: string): { generation: number; chunks: number } | undefined {
        try {
            return this.readHeader(key);
        } catch {
            return undefined;
        }
    }

    private removeChunks(key: string, generation: number, chunks: number): void {
        for (let i = 0; i < chunks; i++) {
            this.storage.set(this.chunkName(key, generation, i), undefined);
        }
    }

    private headerName(key: string): string {
        EncryptedStateStore.checkKey(key);
        return `${EncryptedStateStore.PREFIX}${key}`;
    }

    private chunkName(key: string, generation: number, index: number): string {
        return `${this.headerName(key)}.${generation}.${index}`;
    }

    private associatedData(key: string): Uint8Array {
        return Utf8.encode(`xbox-broadcast/state/v${EncryptedStateStore.FORMAT}\u0000${key}`);
    }

    private static checkKey(key: string): void {
        if (!EncryptedStateStore.KEY_PATTERN.test(key)) {
            throw new RangeError(`State keys are 1-64 characters of a-z, 0-9 and -, got ${JSON.stringify(key)}`);
        }
    }
}
