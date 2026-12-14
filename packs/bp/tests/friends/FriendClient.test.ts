import { register, registerAsync } from "@minecraft/server-gametest";
import { FriendClient } from "../../scripts/friends/FriendClient.ts";
import { Person } from "../../scripts/friends/Person.ts";
import { HttpResponse } from "../../scripts/net/HttpResponse.ts";
import { FakeHttpTransport } from "../util/FakeHttpTransport.ts";
import { TestAssertions } from "../util/TestAssertions.ts";
import { FakeFriendService } from "./FakeFriendService.ts";

const AUTH = "XBL3.0 x=1;t";

register("Person", "guest_accounts", (test) => {
    const assert = new TestAssertions(test);
    const guest = (xuid: string) => Person.isGuest(xuid);
    assert.equal(
        [guest("2535400000000001"), guest("4503599627370496"), guest("9007199254740991"), guest("9007199254740992"), guest("4503599627370495"), guest("abc")],
        [false, true, true, false, false, false],
        "2^52 ≤ xuid < 2^53",
    );
    test.succeed();
});

registerAsync("FriendClient", "reads_people", async (test) => {
    const assert = new TestAssertions(test);
    const transport = new FakeHttpTransport()
        .on("GET", FriendClient.REQUESTS_URL, FakeHttpTransport.json(200, { people: [{ xuid: "1", gamertag: "One" }, { xuid: "2" }], friendRequestSummary: {} }))
        .on("GET", FriendClient.FRIENDS_URL, new HttpResponse(200, ""));
    const client = new FriendClient(transport);
    assert.equal((await client.getFriendRequests(AUTH)).map(String), ["One (1)", "2 (2)"], "requests");
    assert.equal(await client.getFriends(AUTH), [], "empty body");
    assert.equal(
        [transport.requests[0]?.headers?.["x-xbl-contract-version"], transport.requests[0]?.headers?.Authorization],
        ["7", AUTH],
        "headers",
    );
    test.succeed();
});

registerAsync("FriendClient", "change_outcomes", async (test) => {
    const assert = new TestAssertions(test);
    const cases: [string, HttpResponse, object][] = [
        ["accepted", FakeHttpTransport.json(200, { isFriend: true }), { kind: "done" }],
        ["empty 200", new HttpResponse(200, ""), { kind: "done" }],
        ["request sent", FakeHttpTransport.json(200, { isFriend: false, friendRequestSent: true }), { kind: "requested" }],
        ["429", FakeFriendService.error(429, undefined, { "Retry-After": "17" }), { kind: "rate-limited", retryAfterSeconds: 17 }],
        ["429 without header", FakeFriendService.error(429), { kind: "rate-limited", retryAfterSeconds: 60 }],
        ["forbidden", FakeFriendService.error(403, 1011), { kind: "refused", code: 1011 }],
        ["privacy", FakeFriendService.error(403, 1049), { kind: "refused", code: 1049 }],
        ["full", FakeFriendService.error(403, 1028), { kind: "list-full" }],
        ["other", FakeFriendService.error(500, 1039), { kind: "failed", message: 'HTTP 500: {"code":1039,"description":"test"}' }],
    ];
    for (const [what, answer, expected] of cases) {
        const transport = new FakeHttpTransport().on("PUT", FriendClient.getFriendUrl("5"), answer);
        assert.equal(await new FriendClient(transport).add("5", AUTH), expected, what);
    }
    const transport = new FakeHttpTransport().on("DELETE", FriendClient.getFriendUrl("5"), new HttpResponse(204, ""));
    assert.equal(await new FriendClient(transport).remove("5", AUTH), { kind: "done" }, "removed");
    test.succeed();
});
