import { registerAsync } from "@minecraft/server-gametest";
import { WebSocketError } from "../../scripts/net/WebSocketError.ts";
import { RtaClient } from "../../scripts/session/RtaClient.ts";
import { FakeScheduler } from "../util/FakeScheduler.ts";
import { type FakeWebSocket, FakeWebSocketTransport } from "../util/FakeWebSocketTransport.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

const AUTH = "XBL3.0 x=2222;token";
const CONNECTED = '[1,1,0,"sub-1",{"ConnectionId":"conn-abc"}]';

/** Answers the connections subscription with `CONNECTED`. */
function answering(socket: FakeWebSocket): void {
    socket.onSend = (message, s) => {
        if (message.startsWith("[1,1,")) {
            s.receive(CONNECTED);
        }
    };
}

registerAsync("RtaClient", "connects_and_subscribes", async (test) => {
    const assert = new TestAssertions(test);
    const transport = new FakeWebSocketTransport(answering);
    const rta = new RtaClient(transport, new FakeScheduler());
    assert.equal(await rta.connect(AUTH, "2535400000000001"), "conn-abc", "connection ID");
    const socket = transport.last();
    assert.equal([socket.url, socket.headers], [RtaClient.URL, { Authorization: AUTH }], "connect");
    assert.equal(
        socket.sent,
        ['[1,1,"https://sessiondirectory.xboxlive.com/connections/"]', '[1,2,"https://social.xboxlive.com/users/xuid(2535400000000001)/friends"]'],
        "subscriptions",
    );
    test.assert(rta.isOpen(), "open");
    test.succeed();
});

registerAsync("RtaClient", "fails_without_connection_id", async (test) => {
    const assert = new TestAssertions(test);
    const scheduler = new FakeScheduler();
    const silent = new FakeWebSocketTransport();
    const rta = new RtaClient(silent, scheduler);
    const pending = rta.connect(AUTH, "1");
    // connect awaits the transport first; the timeout starts once the subscription is sent
    for (let i = 0; i < 10 && (silent.sockets[0]?.sent.length ?? 0) === 0; i++) {
        await Promise.resolve();
    }
    const rejected = assert.rejects(WebSocketError, pending, "timeout");
    scheduler.advance(RtaClient.TIMEOUT_MS - 1);
    test.assert(silent.last().isOpen(), "still waiting just before the timeout");
    scheduler.advance(1);
    await rejected;
    await pending.catch((error: Error) => assert.equal(error.message.startsWith("No connection ID"), true, error.message));
    test.assert(!silent.last().isOpen(), "socket closed after the timeout");

    const dropping = new FakeWebSocketTransport((socket) => (socket.onSend = (_message, s) => s.drop()));
    await assert.rejects(WebSocketError, new RtaClient(dropping, scheduler).connect(AUTH, "1"), "closed first");

    const refusing = new FakeWebSocketTransport();
    refusing.failWith = new WebSocketError(RtaClient.URL, "Could not connect");
    await assert.rejects(WebSocketError, new RtaClient(refusing, scheduler).connect(AUTH, "1"), "refused");
    test.succeed();
});

registerAsync("RtaClient", "reports_events", async (test) => {
    const assert = new TestAssertions(test);
    const transport = new FakeWebSocketTransport(answering);
    const rta = new RtaClient(transport, new FakeScheduler());
    const events: string[] = [];
    rta.onFriendRequest(() => events.push("friend"));
    rta.onSessionChange(() => events.push("session"));
    rta.onClose(() => events.push("close"));
    await rta.connect(AUTH, "1");
    const socket = transport.last();
    socket.receive('[3,2,{"NotificationType":"IncomingFriendRequestCountChanged"}]');
    socket.receive('[3,1,{"shoulderTaps":[],"ncid":"n1"}]');
    socket.receive('[3,2,{"NotificationType":"Other"}]');
    socket.receive('[2,5,0]');
    socket.receive("not json");
    socket.receive('{"an":"object"}');
    assert.equal(events, ["friend", "session"], "events");
    socket.drop();
    assert.equal(events, ["friend", "session", "close"], "server close");
    test.assert(!rta.isOpen(), "closed");
    test.succeed();
});

registerAsync("RtaClient", "own_close_is_quiet", async (test) => {
    const assert = new TestAssertions(test);
    const transport = new FakeWebSocketTransport(answering);
    const rta = new RtaClient(transport, new FakeScheduler());
    let closes = 0;
    rta.onClose(() => closes++);
    await rta.connect(AUTH, "1");
    const first = transport.last();
    await rta.connect(AUTH, "1");
    test.assert(!first.isOpen(), "reconnecting closes the old socket");
    rta.close();
    test.assert(!transport.last().isOpen(), "closed");
    first.drop();
    assert.equal(closes, 0, "no close events for our own closes");
    test.succeed();
});
