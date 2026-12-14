import { registerAsync } from "@minecraft/server-gametest";
import { FriendClient } from "../../scripts/friends/FriendClient.ts";
import { FriendManager } from "../../scripts/friends/FriendManager.ts";
import { Person } from "../../scripts/friends/Person.ts";
import { TestAssertions } from "../util/TestAssertions.ts";
import { FakeFriendService } from "./FakeFriendService.ts";

registerAsync("FriendManager", "accepts_requests", async (test) => {
    const assert = new TestAssertions(test);
    const service = new FakeFriendService();
    service.requests.set("2535400000000002", "Alice").set("4503599627370500", "Guest").set("2535400000000003", "Bob");
    const friends = await service.createManager();
    friends.start();
    await friends.idle();
    assert.equal(service.changes, ["PUT 2535400000000002", "PUT 2535400000000003"], "accepted in order, guest skipped");
    assert.equal(
        service.logger.take(),
        ["info: Accepted the friend request of Alice (2535400000000002).", "info: Accepted the friend request of Bob (2535400000000003)."],
        "log",
    );
    assert.equal(service.history.getLastSeen("2535400000000002"), service.scheduler.now(), "expiry counts from now");

    service.requests.set("2535400000000004", "Carol");
    friends.onFriendRequest();
    await friends.idle();
    assert.equal(service.changes.at(-1), "PUT 2535400000000004", "RTA event");
    service.requests.set("2535400000000005", "Dave");
    service.scheduler.advance(FriendManager.CHECK_INTERVAL_MS);
    await friends.idle();
    assert.equal(service.changes.at(-1), "PUT 2535400000000005", "periodic check");
    friends.stop();
    service.requests.set("2535400000000006", "Eve");
    service.scheduler.advance(FriendManager.CHECK_INTERVAL_MS * 2);
    friends.onFriendRequest();
    await friends.idle();
    assert.equal(service.changes.length, 4, "nothing after stop");
    test.succeed();
});

registerAsync("FriendManager", "waits_out_rate_limits", async (test) => {
    const assert = new TestAssertions(test);
    const service = new FakeFriendService();
    service.requests.set("11", "A").set("12", "B").set("13", "C");
    const friends = await service.createManager();
    service.answers.push(FakeFriendService.error(429, undefined, { "Retry-After": "45" }));
    friends.start();
    await friends.idle();
    assert.equal(service.changes, ["PUT 11"], "stops at the limit");
    assert.equal(service.logger.take("warn"), ["warn: Xbox Live limits friend changes, waiting 45 s."], "log");
    service.scheduler.advance(FriendManager.CHECK_INTERVAL_MS - 30_000);
    await friends.idle();
    assert.equal(service.changes.length, 1, "a check during the pause sends nothing");
    service.scheduler.advance(15_000);
    await friends.idle();
    assert.equal(service.changes, ["PUT 11", "PUT 11", "PUT 12", "PUT 13"], "resumes after 45 s, one at a time");
    friends.stop();
    test.succeed();
});

registerAsync("FriendManager", "declines_refused_and_stops_when_full", async (test) => {
    const assert = new TestAssertions(test);
    const service = new FakeFriendService();
    service.requests.set("21", "Restricted").set("22", "Normal");
    const friends = await service.createManager();
    service.answers.push(FakeFriendService.error(403, 1049));
    friends.start();
    await friends.idle();
    assert.equal(service.changes, ["PUT 21", "DELETE 21", "PUT 22"], "declined, then the next one");
    test.assert(service.logger.take("warn")[0]?.includes("code 1049") === true, "warned");

    service.requests.set("23", "X").set("24", "Y");
    service.answers.push(FakeFriendService.error(403, 1028));
    friends.onFriendRequest();
    await friends.idle();
    assert.equal(service.changes.slice(3), ["PUT 23"], "stops at a full list");
    assert.equal(service.logger.take("error"), ["error: The friends list is full (1000), so no more friend requests can be accepted."], "log");
    const reads = service.countRequests("GET", FriendClient.REQUESTS_URL);
    service.scheduler.advance(FriendManager.CHECK_INTERVAL_MS);
    await friends.idle();
    assert.equal(service.countRequests("GET", FriendClient.REQUESTS_URL), reads, "no more checks while full");

    service.friends.set("30", "Old");
    friends.remove(new Person("30", "Old"), "not seen for 7 days");
    await friends.idle();
    service.scheduler.advance(FriendManager.CHECK_INTERVAL_MS);
    await friends.idle();
    assert.equal(service.changes.slice(4), ["DELETE 30", "PUT 23", "PUT 24"], "a removal makes room again");
    friends.stop();
    test.succeed();
});

registerAsync("FriendManager", "auto_friend_off", async (test) => {
    const assert = new TestAssertions(test);
    const service = new FakeFriendService();
    service.requests.set("41", "A");
    const friends = await service.createManager(false);
    friends.start();
    friends.onFriendRequest();
    service.scheduler.advance(FriendManager.CHECK_INTERVAL_MS * 3);
    await friends.idle();
    assert.equal([service.changes, service.countRequests("GET", FriendClient.REQUESTS_URL)], [[], 0], "requests left alone");
    service.friends.set("42", "B");
    friends.remove(new Person("42", "B"), "test");
    await friends.idle();
    assert.equal(service.changes, ["DELETE 42"], "removing still works");
    assert.equal(service.logger.take("info"), ["info: Removed B (42) as a friend: test."], "log");
    test.succeed();
});
