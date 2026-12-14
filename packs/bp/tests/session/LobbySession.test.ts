import { register } from "@minecraft/server-gametest";
import { DeterministicRandom } from "../../scripts/crypto/DeterministicRandom.ts";
import { ServerStatus } from "../../scripts/remote/ServerStatus.ts";
import { LobbySession } from "../../scripts/session/LobbySession.ts";
import { MemberNonces } from "../../scripts/session/MemberNonces.ts";
import { TestAssertions } from "../util/TestAssertions.ts";
import { TestBytes } from "../util/TestBytes.ts";

const SESSION = new LobbySession("sess-1", "2535400000000001", "conn-1", 4503599627370495, "pmid-1", "sub-1");

function status(fields: Partial<Record<string, unknown>> = {}): ServerStatus {
    return ServerStatus.fromJson(JSON.stringify({ protocol: 2259, version: "1.26.70", name: "My Server", level: "world", players: 3, maxPlayers: 10, gameType: 1, ...fields }));
}

function custom(body: object): Record<string, unknown> {
    return (body as { properties: { custom: Record<string, unknown> } }).properties.custom;
}

register("LobbySession", "body_matches_broadcaster", (test) => {
    const assert = new TestAssertions(test);
    // Field order and values as MCXboxBroadcast's CreateSessionRequest serializes them
    const expected =
        '{"members":{"me":{"constants":{"system":{"xuid":"2535400000000001","initialize":true}},' +
        '"properties":{"system":{"active":true,"connection":"conn-1","subscription":{"id":"sub-1","changeTypes":["everything"]}}}}},' +
        '"properties":{"system":{"joinRestriction":"followed","readRestriction":"followed","closed":false},' +
        '"custom":{"BroadcastSetting":3,"CrossPlayDisabled":false,"Joinability":"joinable_by_friends","LanGame":false,' +
        '"MaxMemberCount":10,"MemberCount":3,"OnlineCrossPlatformGame":true,' +
        '"SupportedConnections":[{"ConnectionType":7,"HostIpAddress":"","HostPort":0,"NetherNetId":4503599627370495,"PmsgId":"pmid-1"}],' +
        '"TitleId":0,"TransportLayer":2,"levelId":"level","hostName":"My Server","ownerId":"2535400000000001","rakNetGUID":"",' +
        '"worldName":"world","worldType":"Creative","protocol":2259,"version":"1.26.70","isEditorWorld":false,"isHardcore":false,' +
        '"nonces":{"2535400000000002":"00112233aabbccdd"}}}}';
    assert.equal(JSON.stringify(SESSION.createBody(status(), "AltAccount", { "2535400000000002": "00112233aabbccdd" })), expected, "body");
    test.succeed();
});

register("LobbySession", "keeps_join_button_visible", (test) => {
    const assert = new TestAssertions(test);
    const counts = (players: number, maxPlayers: number) => {
        const c = custom(SESSION.createBody(status({ players, maxPlayers }), "x", {}));
        return [c.MemberCount, c.MaxMemberCount];
    };
    assert.equal(counts(0, 10), [1, 10], "empty shows one player");
    assert.equal(counts(10, 10), [10, 11], "full shows one free slot");
    assert.equal(counts(12, 10), [12, 13], "over full");
    assert.equal(counts(0, 0), [1, 2], "no limit reported");
    test.succeed();
});

register("LobbySession", "names_and_modes", (test) => {
    const assert = new TestAssertions(test);
    const names = (fields: Record<string, unknown>) => {
        const c = custom(SESSION.createBody(status(fields), "AltAccount", {}));
        return [c.hostName, c.worldName, c.worldType, c.isHardcore];
    };
    assert.equal(names({ name: "§aGreen §lServer", level: "§6Gold" }), ["Green Server", "Gold", "Creative", false], "formatting removed");
    assert.equal(names({ name: "", level: "" }), ["AltAccount", "AltAccount", "Creative", false], "fallbacks");
    assert.equal(names({ gameType: 0, hardcore: true }), ["My Server", "world", "Survival", true], "survival hardcore");
    assert.equal(names({ gameType: 2 }), ["My Server", "world", "Adventure", false], "adventure");
    assert.equal(names({ gameType: 6 }), ["My Server", "world", "Survival", false], "unknown mode");
    test.succeed();
});

register("LobbySession", "rotation_keeps_identity", (test) => {
    const assert = new TestAssertions(test);
    const next = SESSION.withId("sess-2", "sub-2");
    assert.equal([next.id, next.subscriptionId, next.xuid, next.connectionId, next.netherNetId, next.pmid], ["sess-2", "sub-2", SESSION.xuid, "conn-1", SESSION.netherNetId, "pmid-1"], "fields");
    test.succeed();
});

register("MemberNonces", "follows_members", (test) => {
    const assert = new TestAssertions(test);
    const nonces = new MemberNonces(new DeterministicRandom(TestBytes.filler(32, 1)));
    test.assert(!nonces.sync(["host"], "host"), "host alone: no change");
    assert.equal(nonces.toJSON(), {}, "host gets none");
    test.assert(nonces.sync(["host", "a", "b"], "host"), "two joined");
    const first = nonces.toJSON();
    assert.equal(Object.keys(first), ["a", "b"], "keys");
    test.assert(/^[0-9a-f]{16}$/.test(first.a!) && first.a !== first.b, `nonces ${JSON.stringify(first)}`);
    test.assert(!nonces.sync(["b", "a", "host"], "host"), "same members: no change");
    test.assert(nonces.sync(["host", "b"], "host"), "a left");
    assert.equal(nonces.toJSON(), { b: first.b }, "b keeps its nonce");
    nonces.clear();
    assert.equal(nonces.toJSON(), {}, "cleared");
    test.succeed();
});
