import { system } from "@minecraft/server";
import type { Test } from "@minecraft/server-gametest";
import { sha256 } from "@noble/hashes/sha2.js";
import { P256SigningKey } from "../../scripts/crypto/P256SigningKey.ts";
import { Hex } from "../../scripts/util/Hex.ts";
import { TestBytes } from "../util/TestBytes.ts";
import { Stopwatch } from "../util/Stopwatch.ts";

/**
 * Times ECDSA P-256 signing the way Xbox Live's `Signature` header needs it:
 * SHA-256 over ~3 KB (policy version, timestamp, method, path, XBL3.0 authorization header, body).
 * Every measured step runs in its own tick, so each is its own spike.
 */
export class SigningBenchmark {
    static readonly LOG_PREFIX = "[benchmark]";
    static readonly RUNS = 10;
    static readonly PAYLOAD_SIZE = 3072;
    static readonly CHUNK_SIZE = 1024;

    /** Computed in Node; the signature verified with OpenSSL. */
    static readonly EXPECTED_DIGEST = "3dedbe25c5ff01c827287bf81fa49e3213aa4204184de9a924189fddc9197c31";
    static readonly EXPECTED_SIGNATURE =
        "1e60b007268adb2e73b1c65fefd08baff27588bcd95a5b31a8b026c4aa4fc56f" +
        "24676a84d656951e36a045dea4689c5241c015d96ccdd3f14b01b742efc47647";

    private readonly payload = TestBytes.filler(SigningBenchmark.PAYLOAD_SIZE, 7);

    private readonly firstUseTime = new Stopwatch();
    private readonly hashTime = new Stopwatch();
    private readonly signTime = new Stopwatch();
    private readonly verifyTime = new Stopwatch();

    constructor(private readonly test: Test) {}

    async run(): Promise<void> {
        const key = new P256SigningKey(sha256(TestBytes.filler(32, 1)));
        await system.waitTicks(1);

        // The first multiplication by the base point builds noble's table for it, unless another test did first
        this.firstUseTime.measure(() => key.getPublicKey());
        await system.waitTicks(1);

        const digest = this.hash();
        this.assertEqual(Hex.encode(digest), SigningBenchmark.EXPECTED_DIGEST, "digest");
        await system.waitTicks(1);

        for (let i = 0; i < SigningBenchmark.RUNS; i++) {
            const signature = this.signTime.measure(() => key.signDigest(digest));
            this.assertEqual(Hex.encode(signature), SigningBenchmark.EXPECTED_SIGNATURE, `signature ${i}`);
            await system.waitTicks(1);
        }

        const valid = this.verifyTime.measure(() =>
            key.verify(Hex.decode(SigningBenchmark.EXPECTED_SIGNATURE), this.payload),
        );
        this.test.assert(valid, "signature does not verify");

        this.log(`first public key (builds the base point table if nothing did yet): ${this.firstUseTime}`);
        this.log(`sha256 of ${this.payload.length} bytes in ${SigningBenchmark.CHUNK_SIZE} byte chunks: ${this.hashTime}`);
        this.log(`sign: ${this.signTime}`);
        this.log(`verify (with sha256): ${this.verifyTime}`);
    }

    /** Incremental, the way the hashing could be spread over ticks. */
    private hash(): Uint8Array {
        return this.hashTime.measure(() => {
            const hasher = sha256.create();
            for (let offset = 0; offset < this.payload.length; offset += SigningBenchmark.CHUNK_SIZE) {
                hasher.update(this.payload.subarray(offset, offset + SigningBenchmark.CHUNK_SIZE));
            }
            return hasher.digest();
        });
    }

    private assertEqual(actual: string, expected: string, what: string): void {
        this.test.assert(actual === expected, `${what}: expected ${expected}, got ${actual}`);
    }

    private log(message: string): void {
        console.info(`${SigningBenchmark.LOG_PREFIX} ${message}`);
    }
}
