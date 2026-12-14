import { registerAsync } from "@minecraft/server-gametest";
import { DeterministicRandom } from "../../scripts/crypto/DeterministicRandom.ts";
import { WebSocketError } from "../../scripts/net/WebSocketError.ts";
import { SignalingClient } from "../../scripts/signaling/SignalingClient.ts";
import { FakeScheduler } from "../util/FakeScheduler.ts";
import { type FakeWebSocket, FakeWebSocketTransport } from "../util/FakeWebSocketTransport.ts";
import { TestAssertions } from "../util/TestAssertions.ts";
import { TestBytes } from "../util/TestBytes.ts";

const AUTH = "MCToken eyJ.test";

interface Rpc {
    id?: string;
    method?: string;
    params?: { toPlayerId?: string; message?: string };
    result?: unknown;
}

/** A fake service that answers requests while `answering` is on. */
class FakeSignalingService {
    answering = true;
    readonly transport = new FakeWebSocketTransport((socket) => {
        socket.onSend = (message, s) => {
            const rpc = JSON.parse(message) as Rpc;
            if (this.answering && rpc.method !== undefined && rpc.id !== undefined) {
                s.receive(JSON.stringify({ id: rpc.id, result: null, jsonrpc: "2.0" }));
            }
        };
    });
    readonly scheduler = new FakeScheduler();
    readonly client = new SignalingClient(this.transport, this.scheduler, new DeterministicRandom(TestBytes.filler(32, 5)));

    socket(): FakeWebSocket {
        return this.transport.last();
    }

    /** What we sent, parsed. */
    sent(): Rpc[] {
        return this.socket().sent.map((message) => JSON.parse(message) as Rpc);
    }

    /** Messages sent to players: [to, inner method, inner params]. */
    messages(): [string, string, Record<string, string>][] {
        return this.sent()
            .filter((rpc) => rpc.method === SignalingClient.SEND_MESSAGE)
            .map((rpc) => {
                const inner = JSON.parse(rpc.params!.message!) as { method: string; params: Record<string, string> };
                return [rpc.params!.toPlayerId!, inner.method, inner.params];
            });
    }
}

function delivery(from: string, id: string, signal: string, method = SignalingClient.WEBRTC): object {
    return { From: from, Id: id, Message: JSON.stringify({ jsonrpc: "2.0", method, params: { netherNetId: "99", message: signal } }) };
}

registerAsync("SignalingClient", "connects_with_turn_auth", async (test) => {
    const assert = new TestAssertions(test);
    const service = new FakeSignalingService();
    await service.client.connect(AUTH);
    const socket = service.socket();
    assert.equal([socket.url, socket.headers.Authorization], [SignalingClient.URL, AUTH], "connect");
    test.assert(socket.headers["session-id"] !== socket.headers["request-id"], "fresh IDs");
    const [first] = service.sent();
    assert.equal(Object.keys(first!), ["params", "jsonrpc", "method", "id"], "request fields in Broadcaster's order");
    assert.equal([first!.method, first!.params], [SignalingClient.TURN_AUTH, {}], "TURN auth first");
    test.assert(service.client.isOpen(), "open");
    test.succeed();
});

registerAsync("SignalingClient", "fails_when_unanswered", async (test) => {
    const assert = new TestAssertions(test);
    const service = new FakeSignalingService();
    service.answering = false;
    let closes = 0;
    service.client.onClose(() => closes++);
    const pending = service.client.connect(AUTH);
    const rejected = assert.rejects(WebSocketError, pending, "timeout");
    // connect awaits the transport first; the timeout starts once the first request is sent
    for (let i = 0; i < 10 && (service.transport.sockets[0]?.sent.length ?? 0) === 0; i++) {
        await Promise.resolve();
    }
    service.scheduler.advance(SignalingClient.CONNECT_TIMEOUT_MS);
    await rejected;
    test.assert(!service.socket().isOpen(), "socket closed");

    assert.equal(closes, 1, "reported as a close");

    const transport = new FakeWebSocketTransport((socket) => (socket.onSend = (_m, s) => s.drop()));
    const client = new SignalingClient(transport, new FakeScheduler(), new DeterministicRandom(TestBytes.filler(32, 6)));
    await assert.rejects(WebSocketError, client.connect(AUTH), "closed while connecting");
    test.succeed();
});

registerAsync("SignalingClient", "receives_and_confirms_signals", async (test) => {
    const assert = new TestAssertions(test);
    const service = new FakeSignalingService();
    const signals: string[] = [];
    service.client.onSignal((from, signal) => signals.push(`${from}: ${signal}`));
    await service.client.connect(AUTH);
    const socket = service.socket();
    // A single message with a request ID, then a batch without one
    socket.receive(JSON.stringify({ jsonrpc: "2.0", method: SignalingClient.RECEIVE_MESSAGE, id: 7, params: delivery("player-1", "m1", "CONNECTREQUEST 42 v=0") }));
    socket.receive(
        JSON.stringify({
            jsonrpc: "2.0",
            method: SignalingClient.RECEIVE_MESSAGE,
            params: [delivery("player-1", "m2", "CANDIDATEADD 42 candidate:1"), delivery("player-2", "m3", "ignored", "Other_Method")],
        }),
    );
    assert.equal(signals, ["player-1: CONNECTREQUEST 42 v=0", "player-1: CANDIDATEADD 42 candidate:1"], "signals");
    const results = service.sent().filter((rpc) => "result" in rpc);
    assert.equal(results, [{ id: 7, result: null, jsonrpc: "2.0" }], "result for the request with an ID");
    assert.equal(
        service.messages().map(([to, method, params]) => [to, method, params.messageId]),
        [
            ["player-1", SignalingClient.DELIVERY, "m1"],
            ["player-1", SignalingClient.DELIVERY, "m2"],
            ["player-2", SignalingClient.DELIVERY, "m3"],
        ],
        "delivery notifications",
    );
    socket.receive('{"jsonrpc":"2.0","method":"System_Ping_v1_0","id":"p1"}');
    assert.equal(service.sent().at(-1), { id: "p1", result: null, jsonrpc: "2.0" }, "server ping answered");
    socket.receive("not json");
    socket.receive('{"jsonrpc":"2.0","method":"Signaling_ReceiveMessage_v1_0","params":{"From":1}}');
    test.succeed();
});

registerAsync("SignalingClient", "sends_signals", async (test) => {
    const assert = new TestAssertions(test);
    const service = new FakeSignalingService();
    await assert.rejects(WebSocketError, (async () => service.client.send("p", "1", "x"))(), "not connected");
    await service.client.connect(AUTH);
    service.client.send("player-1", "1234567890", "CONNECTRESPONSE 42 v=0\r\n");
    const [to, method, params] = service.messages().at(-1)!;
    assert.equal([to, method, params], ["player-1", SignalingClient.WEBRTC, { netherNetId: "1234567890", message: "CONNECTRESPONSE 42 v=0\r\n" }], "message");
    test.succeed();
});

registerAsync("SignalingClient", "keepalive_detects_silence", async (test) => {
    const assert = new TestAssertions(test);
    const service = new FakeSignalingService();
    const closes: string[] = [];
    service.client.onClose(() => closes.push("close"));
    await service.client.connect(AUTH);
    service.scheduler.advance(SignalingClient.PING_INTERVAL_MS);
    assert.equal(service.sent().at(-1)?.method, SignalingClient.PING, "ping after 50 s");
    service.scheduler.advance(SignalingClient.PING_INTERVAL_MS);
    test.assert(service.client.isOpen(), "answered pings keep it open");
    service.answering = false;
    service.scheduler.advance(SignalingClient.PING_INTERVAL_MS);
    test.assert(service.client.isOpen(), "one unanswered ping is fine");
    service.scheduler.advance(SignalingClient.PING_INTERVAL_MS);
    test.assert(!service.client.isOpen() && !service.socket().isOpen(), "closed when the next ping is due");
    assert.equal(closes, ["close"], "reported as a close");
    service.scheduler.advance(SignalingClient.PING_INTERVAL_MS * 3);
    assert.equal(closes, ["close"], "no more pings");
    test.succeed();
});

registerAsync("SignalingClient", "close_events", async (test) => {
    const assert = new TestAssertions(test);
    const service = new FakeSignalingService();
    let closes = 0;
    service.client.onClose(() => closes++);
    await service.client.connect(AUTH);
    service.client.close();
    assert.equal(closes, 0, "own close is quiet");
    await service.client.connect(AUTH);
    service.socket().drop();
    assert.equal(closes, 1, "server close reported");
    test.assert(!service.client.isOpen(), "closed");
    test.succeed();
});
