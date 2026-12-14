import { register, registerAsync } from "@minecraft/server-gametest";
import { FriendExpiry } from "../../scripts/friends/FriendExpiry.ts";
import { PlayerHistory } from "../../scripts/friends/PlayerHistory.ts";
import { MemoryPropertyStorage } from "../util/MemoryPropertyStorage.ts";
import { DeterministicRandom } from "../../scripts/crypto/DeterministicRandom.ts";
import { EncryptedStateStore } from "../../scripts/storage/EncryptedStateStore.ts";
import { RecordingLogger } from "../util/RecordingLogger.ts";
import { TestAssertions } from "../util/TestAssertions.ts";
import { TestBytes } from "../util/TestBytes.ts";
import { FakeFriendService } from "./FakeFriendService.ts";

const DAY = FriendExpiry.DAY_MS;
const HOST = "2535400000000001";

register("PlayerHistory", "records_and_persists", (test) => {
    const assert = new TestAssertions(test);
    const storage = new MemoryPropertyStorage();
    const store = () => new EncryptedStateStore(storage, TestBytes.filler(32, 1), new DeterministicRandom(TestBytes.filler(32, 2)));
    const logger = new RecordingLogger();
    const history = new PlayerHistory(store(), logger);
    history.markSeen(["a", "b"], 1_000);
    const writes = () => [...storage.values.keys()].filter((key) => key.startsWith("xbox-broadcast:players")).length;
    test.assert(writes() > 0, "saved");
    history.markSeen(["a"], 1_000 + PlayerHistory.RESOLUTION_MS - 1);
    assert.equal(history.getLastSeen("a"), 1_000, "not updated within the resolution");
    history.markSeen(["a"], 1_000 + PlayerHistory.RESOLUTION_MS);
    history.forget("b");
    const reloaded = new PlayerHistory(store(), logger);
    assert.equal([reloaded.getLastSeen("a"), reloaded.getLastSeen("b"), reloaded.getLastSeen("c")], [1_000 + PlayerHistory.RESOLUTION_MS, undefined, undefined], "reloaded");

    const wrongKey = new PlayerHistory(new EncryptedStateStore(storage, TestBytes.filler(32, 9), new DeterministicRandom(TestBytes.filler(32, 2))), logger);
    assert.equal(wrongKey.getLastSeen("a"), undefined, "unreadable history starts empty");
    test.assert(logger.take("warn")[0]?.startsWith("warn: The player history can't be read") === true, "warned");
    test.succeed();
});

registerAsync("FriendExpiry", "removes_inactive_friends", async (test) => {
    const assert = new TestAssertions(test);
    const service = new FakeFriendService();
    const credentials = await service.signIn();
    const friends = await service.createManager(false);
    const now = service.scheduler.now();
    service.friends.set("51", "Active").set("52", "Gone").set("53", "New").set(HOST, "Self");
    service.history.markSeen(["51"], now - 6 * DAY);
    service.history.markSeen(["52"], now - 7 * DAY);
    const expiry = new FriendExpiry(service.client, friends, service.history, service.scheduler, credentials, service.logger, 7);
    expiry.start();
    await expiry.idle();
    await friends.idle();
    assert.equal(service.changes, ["DELETE 52"], "only the one gone 7 days");
    assert.equal(service.logger.take("info"), ["info: Removed Gone (52) as a friend: not seen for 7 days."], "log");
    assert.equal([service.history.getLastSeen("53"), service.history.getLastSeen("52"), service.history.getLastSeen(HOST)], [now, undefined, undefined], "new friend counted from now, removed one forgotten");

    service.scheduler.advance(FriendExpiry.CHECK_INTERVAL_MS);
    await expiry.idle();
    await friends.idle();
    assert.equal(service.changes, ["DELETE 52"], "nothing more after 30 min");
    service.scheduler.advance(DAY);
    await expiry.idle();
    await friends.idle();
    assert.equal(service.changes, ["DELETE 52", "DELETE 51"], "the next one after another day");
    expiry.stop();
    test.succeed();
});
