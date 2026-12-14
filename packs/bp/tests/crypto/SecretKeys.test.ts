import { register } from "@minecraft/server-gametest";
import { SecretKeys } from "../../scripts/crypto/SecretKeys.ts";
import { Hex } from "../../scripts/util/Hex.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

// Computed in Node (crypto.hkdfSync, and seed mod (n - 1) + 1 with native BigInt). These must never change:
// a different device key signs every server out.
const SECRET = "test-secret-for-game-tests-only-0123456789";
const DEVICE_PUBLIC_KEY = "037e045c6a646f216b89163151793b64b5cd703f1935bc8722e68ea31703d06498";
const DEVICE_ID = "5016a131-ef84-4376-b21b-87971385b55d";
const STORAGE_KEY = "cbea7f27d251d032e3937acf4922b8002f98489a1a8ebd25bc8d555d0970c963";

register("SecretKeys", "derivations_are_stable", (test) => {
    const assert = new TestAssertions(test);
    const keys = new SecretKeys(SECRET);
    assert.equal(Hex.encode(keys.getDeviceKey().getPublicKey(true)), DEVICE_PUBLIC_KEY, "device key");
    assert.equal(keys.getDeviceId(), DEVICE_ID, "device id");
    assert.equal(Hex.encode(keys.getStorageKey()), STORAGE_KEY, "storage key");
    test.succeed();
}).maxTicks(100);

register("SecretKeys", "random_differs_per_start_time", (test) => {
    const assert = new TestAssertions(test);
    const keys = new SecretKeys(SECRET);
    const a = Hex.encode(keys.createRandom(1_800_000_000_000).nextBytes(16));
    const b = Hex.encode(keys.createRandom(1_800_000_000_001).nextBytes(16));
    test.assert(a !== b, "same output for different start times");
    assert.equal(Hex.encode(keys.createRandom(1_800_000_000_000).nextBytes(16)), a, "same start time");
    const other = Hex.encode(new SecretKeys(`${SECRET}x`).createRandom(1_800_000_000_000).nextBytes(16));
    test.assert(other !== a, "same output for a different secret");
    test.succeed();
});
