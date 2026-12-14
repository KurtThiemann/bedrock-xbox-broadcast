import { world } from "@minecraft/server";
import { register } from "@minecraft/server-gametest";
import { DeterministicRandom } from "../../scripts/crypto/DeterministicRandom.ts";
import { EncryptedStateStore } from "../../scripts/storage/EncryptedStateStore.ts";
import { StoredStateError } from "../../scripts/storage/StoredStateError.ts";
import { WorldPropertyStorage } from "../../scripts/storage/WorldPropertyStorage.ts";
import { MemoryPropertyStorage } from "../util/MemoryPropertyStorage.ts";
import { TestAssertions } from "../util/TestAssertions.ts";
import { TestBytes } from "../util/TestBytes.ts";

const KEY = TestBytes.filler(32, 9);
const VALUE = { refreshToken: "M.C5_BAY.0.U.-abc", expires: 1800000000000, gamertag: "Ünï 😀", list: [1, 2, 3] };

function storeOn(storage: MemoryPropertyStorage | WorldPropertyStorage, key = KEY): EncryptedStateStore {
    return new EncryptedStateStore(storage, key, new DeterministicRandom(TestBytes.filler(32, 5)));
}

register("EncryptedStateStore", "round_trip_and_delete", (test) => {
    const assert = new TestAssertions(test);
    const storage = new MemoryPropertyStorage();
    const store = storeOn(storage);
    assert.equal(store.read("msa"), undefined, "missing");
    store.write("msa", VALUE);
    assert.equal(store.read("msa"), VALUE, "read back");
    assert.equal(storeOn(storage).read("msa"), VALUE, "read by a new instance");
    test.assert(![...storage.values.values()].some((v) => v.includes("refreshToken") || v.includes("M.C5")), "plaintext visible");
    store.write("msa", { other: true });
    assert.equal(store.read("msa"), { other: true }, "overwritten");
    assert.equal(storage.values.size, 2, "old chunks removed");
    store.delete("msa");
    assert.equal(store.read("msa"), undefined, "deleted");
    assert.equal(storage.values.size, 0, "nothing left");
    test.succeed();
});

register("EncryptedStateStore", "splits_large_values", (test) => {
    const assert = new TestAssertions(test);
    const storage = new MemoryPropertyStorage(1000);
    const store = storeOn(storage);
    const big = { data: "t".repeat(5000) };
    store.write("big", big);
    assert.equal(store.read("big"), big, "read back");
    test.assert(storage.values.size >= 8, `${storage.values.size} properties`);
    store.write("big", { small: 1 });
    assert.equal(storage.values.size, 2, "old chunks removed after shrinking");
    test.succeed();
});

register("EncryptedStateStore", "rejects_wrong_key_and_tampering", (test) => {
    const assert = new TestAssertions(test);
    const storage = new MemoryPropertyStorage();
    storeOn(storage).write("msa", VALUE);
    assert.throws(StoredStateError, () => storeOn(storage, TestBytes.filler(32, 10)).read("msa"), "other key");

    const chunkName = [...storage.values.keys()].find((name) => name !== "xbox-broadcast:msa") as string;
    const original = storage.values.get(chunkName) as string;
    const changed = original[20] === "A" ? "B" : "A";
    storage.values.set(chunkName, original.slice(0, 20) + changed + original.slice(21));
    assert.throws(StoredStateError, () => storeOn(storage).read("msa"), "changed ciphertext");
    storage.values.set(chunkName, original);

    // Moving a value to another key must not decrypt: the key is in the associated data
    storage.values.set("xbox-broadcast:copy", storage.values.get("xbox-broadcast:msa") as string);
    storage.values.set(chunkName.replace("msa", "copy"), original);
    assert.throws(StoredStateError, () => storeOn(storage).read("copy"), "moved to another key");

    storage.values.delete(chunkName);
    assert.throws(StoredStateError, () => storeOn(storage).read("msa"), "missing chunk");
    storage.values.set("xbox-broadcast:msa", "garbage");
    assert.throws(StoredStateError, () => storeOn(storage).read("msa"), "bad header");
    storeOn(storage).write("msa", VALUE);
    assert.equal(storeOn(storage).read("msa"), VALUE, "overwrites a broken value");
    test.succeed();
});

register("EncryptedStateStore", "nonces_differ", (test) => {
    const storage = new MemoryPropertyStorage();
    const store = storeOn(storage);
    store.write("a", VALUE);
    const first = storage.values.get("xbox-broadcast:a.0.0");
    store.write("a", VALUE);
    test.assert(first !== storage.values.get("xbox-broadcast:a.1.0"), "same ciphertext for the same value");
    test.succeed();
});

register("EncryptedStateStore", "checks_keys", (test) => {
    const assert = new TestAssertions(test);
    const store = storeOn(new MemoryPropertyStorage());
    for (const bad of ["", "Upper", "with space", "dot.ted", "x".repeat(65)]) {
        assert.throws(RangeError, () => store.write(bad, 1), JSON.stringify(bad));
    }
    assert.throws(RangeError, () => new EncryptedStateStore(new MemoryPropertyStorage(), new Uint8Array(16), new DeterministicRandom(KEY)), "16-byte key");
    test.succeed();
});

register("EncryptedStateStore", "world_properties", (test) => {
    const assert = new TestAssertions(test);
    const store = storeOn(new WorldPropertyStorage());
    const big = { data: "w".repeat(50000) };
    store.write("test-world", big);
    assert.equal(store.read("test-world"), big, "read back from the world");
    test.assert(world.getDynamicPropertyIds().filter((id) => id.startsWith("xbox-broadcast:test-world")).length === 4, "header and 3 chunks");
    store.delete("test-world");
    assert.equal(world.getDynamicPropertyIds().filter((id) => id.startsWith("xbox-broadcast:test-world")), [], "removed");
    test.succeed();
});
