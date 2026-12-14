import { register, registerAsync } from "@minecraft/server-gametest";
import { HttpError } from "../../scripts/net/HttpError.ts";
import { HttpErrorKind } from "../../scripts/net/HttpErrorKind.ts";
import { HttpResponse } from "../../scripts/net/HttpResponse.ts";
import { RemoteTarget } from "../../scripts/remote/RemoteTarget.ts";
import { JoinRelay, type SignalSender } from "../../scripts/signaling/JoinRelay.ts";
import { OfferSdp } from "../../scripts/signaling/OfferSdp.ts";
import { Signal } from "../../scripts/signaling/Signal.ts";
import { WebSocketError } from "../../scripts/net/WebSocketError.ts";
import { FakeHttpTransport } from "../util/FakeHttpTransport.ts";
import { FakeScheduler } from "../util/FakeScheduler.ts";
import { RecordingLogger } from "../util/RecordingLogger.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

const TARGET = new RemoteTarget("127.0.0.1", 19132);
const OFFER = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\n";
const ANSWER = "v=0\r\no=- 3 4 IN IP4 127.0.0.1\r\ns=-\r\n";
const V4 = "candidate:1 1 udp 2122260223 192.168.1.20 50000 typ host";
const V6 = "candidate:2 1 udp 2122262783 2001:db8::5 50001 typ host";

/** A relay on a fake server and signaling connection. */
class RelayFixture {
    readonly scheduler = new FakeScheduler();
    readonly logger = new RecordingLogger();
    readonly sent: string[] = [];
    readonly transport = new FakeHttpTransport();
    signalingOpen = true;
    readonly sender: SignalSender = {
        send: (to, networkId, signal) => {
            if (!this.signalingOpen) {
                throw new WebSocketError("wss://signal", "Not connected");
            }
            this.sent.push(`${to}|${networkId}|${signal}`);
        },
    };
    readonly relay = new JoinRelay(this.transport, this.sender, this.scheduler, () => TARGET.getJoinUrl(false), "777", this.logger);

    /** Moves the clock and lets the relay's requests finish. */
    async advance(ms: number): Promise<void> {
        this.scheduler.advance(ms);
        for (let i = 0; i < 20; i++) {
            await Promise.resolve();
        }
    }

    posts(): { url: string; body?: string; headers?: Readonly<Record<string, string>> }[] {
        return this.transport.requests.filter((r) => r.method === "POST");
    }
}

register("Signal", "parses", (test) => {
    const assert = new TestAssertions(test);
    const parse = (raw: string) => {
        const signal = Signal.parse(raw);
        return signal && [signal.type, signal.connectionId, signal.payload];
    };
    assert.equal(parse("CONNECTREQUEST 1234 v=0\r\na b c"), ["CONNECTREQUEST", "1234", "v=0\r\na b c"], "payload keeps spaces");
    assert.equal(parse("CONNECTERROR 5"), ["CONNECTERROR", "5", ""], "no payload");
    assert.equal(parse("CONNECTERROR 5 "), ["CONNECTERROR", "5", ""], "empty payload");
    assert.equal([parse("CONNECTREQUEST"), parse(" 12 x"), parse("A été x"), parse("A  x")], [undefined, undefined, undefined, undefined], "invalid");
    assert.equal(new Signal("CONNECTRESPONSE", "9", "v=0").toString(), "CONNECTRESPONSE 9 v=0", "format");
    test.succeed();
});

register("OfferSdp", "completes_and_filters", (test) => {
    const assert = new TestAssertions(test);
    const complete = OfferSdp.complete(`${OFFER}\r\n  `, [V4, ` a=${V6} `, "", "  "]);
    assert.equal(complete, `${OFFER}a=${V4}\r\na=${V6}\r\n`, "candidates appended once each, with a=");
    assert.equal(OfferSdp.withoutIpv6Candidates(complete), `${OFFER}a=${V4}\r\n`, "IPv6 dropped");
    const mdns = "a=candidate:3 1 udp 1 4c1f2f5a-1b2c.local 50002 typ host\r\n";
    assert.equal(OfferSdp.withoutIpv6Candidates(`${OFFER}${mdns}`), `${OFFER}${mdns}`, "mDNS names kept");
    test.succeed();
});

registerAsync("JoinRelay", "relays_offer_with_candidates", async (test) => {
    const assert = new TestAssertions(test);
    const f = new RelayFixture();
    f.transport.on("POST", `${TARGET.getJoinUrl(false)}/4242`, new HttpResponse(200, ANSWER));
    f.relay.handle("player-1", `CONNECTREQUEST 4242 ${OFFER}`);
    await f.advance(400);
    f.relay.handle("player-1", `CANDIDATEADD 4242 ${V4}`);
    await f.advance(400);
    f.relay.handle("player-1", `CANDIDATEADD 4242 ${V6}`);
    f.relay.handle("player-2", "CANDIDATEADD 4242 candidate:9 1 udp 1 10.0.0.9 1 typ host");
    await f.advance(499);
    assert.equal(f.posts().length, 0, "waits 500 ms after the last candidate");
    await f.advance(1);
    const [post] = f.posts();
    assert.equal(post?.url, "http://127.0.0.1:19132/v1/join/4242", "url");
    assert.equal(post?.headers, { "Content-Type": "application/sdp", Accept: "application/sdp" }, "headers");
    assert.equal(post?.body, `${OFFER}a=${V4}\r\n`, "complete offer, IPv6 and other players' candidates left out");
    assert.equal(f.sent, [`player-1|777|CONNECTRESPONSE 4242 ${ANSWER}`], "answer sent back");
    assert.equal(f.logger.take(), ["info: Relayed a join to the server (2 trickled candidates)."], "log");
    f.relay.handle("player-1", `CANDIDATEADD 4242 ${V4}`);
    await f.advance(5000);
    assert.equal(f.posts().length, 1, "late candidates dropped");
    test.succeed();
});

registerAsync("JoinRelay", "relays_after_three_seconds_at_most", async (test) => {
    const assert = new TestAssertions(test);
    const f = new RelayFixture();
    f.transport.on("POST", /\/v1\/join\/7$/, new HttpResponse(200, ANSWER));
    f.relay.handle("p", `CONNECTREQUEST 7 ${OFFER}`);
    // A candidate every 400 ms keeps the quiet timer from firing
    for (let i = 0; i < 7; i++) {
        await f.advance(400);
        f.relay.handle("p", `CANDIDATEADD 7 ${V4}`);
    }
    assert.equal(f.posts().length, 0, "still collecting at 2.8 s");
    await f.advance(200);
    assert.equal(f.posts().length, 1, "relayed at 3 s");
    await f.advance(5000);
    assert.equal(f.posts().length, 1, "only once");
    test.succeed();
});

registerAsync("JoinRelay", "replaced_and_cancelled_offers", async (test) => {
    const assert = new TestAssertions(test);
    const f = new RelayFixture();
    f.transport.on("POST", /\/v1\/join\//, new HttpResponse(200, ANSWER));
    f.relay.handle("p", `CONNECTREQUEST 1 ${OFFER}`);
    await f.advance(300);
    f.relay.handle("p", `CONNECTREQUEST 1 ${OFFER}a=replaced\r\n`);
    await f.advance(500);
    assert.equal(f.posts().map((p) => p.body?.includes("replaced")), [true], "only the newer offer");
    f.relay.handle("p", `CONNECTREQUEST 2 ${OFFER}`);
    f.relay.handle("someone-else", "CONNECTERROR 2 6");
    f.relay.handle("p", "CONNECTERROR 2 6");
    f.relay.handle("p", `CONNECTREQUEST 3 ${OFFER}`);
    f.relay.stop();
    await f.advance(5000);
    assert.equal(f.posts().length, 1, "cancelled by the client and by stop");
    f.relay.handle("p", "garbage");
    f.relay.handle("p", "CONNECTRESPONSE 9 v=0");
    test.succeed();
});

registerAsync("JoinRelay", "reports_failures", async (test) => {
    const assert = new TestAssertions(test);
    const cases: [string, HttpResponse | Error, number][] = [
        ["refused", new HttpError(HttpErrorKind.Refused, TARGET.getJoinUrl(false), "Connection refused"), JoinRelay.ERROR_SERVER_NOT_FOUND],
        ["rejected", new HttpResponse(403, ""), JoinRelay.ERROR_CONNECT_REQUEST],
        ["no SDP", new HttpResponse(200, "busy"), JoinRelay.ERROR_CONNECT_REQUEST],
    ];
    for (const [what, answer, code] of cases) {
        const f = new RelayFixture();
        f.transport.on("POST", /\/v1\/join\//, answer);
        f.relay.handle("p", `CONNECTREQUEST 5 ${OFFER}`);
        await f.advance(500);
        assert.equal(f.sent, [`p|777|CONNECTERROR 5 ${code}`], what);
        const errors = f.logger.take("error");
        test.assert(errors.length === 1 && errors[0]!.startsWith("error: A player couldn't join: "), errors.join("\n"));
    }
    const f = new RelayFixture();
    f.transport.on("POST", /\/v1\/join\//, new HttpResponse(200, ANSWER));
    f.signalingOpen = false;
    f.relay.handle("p", `CONNECTREQUEST 5 ${OFFER}`);
    await f.advance(500);
    const warnings = f.logger.take("warn");
    test.assert(warnings.length === 1 && warnings[0]!.includes("Couldn't send the server's answer"), warnings.join("\n"));
    test.succeed();
});

registerAsync("JoinRelay", "escapes_connection_ids", async (test) => {
    const assert = new TestAssertions(test);
    const f = new RelayFixture();
    f.transport.on("POST", /\/v1\/join\//, new HttpResponse(200, ANSWER));
    f.relay.handle("p", `CONNECTREQUEST a/b?c#d ${OFFER}`);
    await f.advance(500);
    assert.equal(f.posts()[0]?.url, "http://127.0.0.1:19132/v1/join/a%2Fb%3Fc%23d", "url");
    test.succeed();
});

registerAsync("JoinRelay", "uses_current_scheme", async (test) => {
    const assert = new TestAssertions(test);
    const scheduler = new FakeScheduler();
    const transport = new FakeHttpTransport().on("POST", /\/v1\/join\//, new HttpResponse(200, ANSWER));
    let url = TARGET.getJoinUrl(true);
    const relay = new JoinRelay(transport, { send: () => {} }, scheduler, () => url, "777", new RecordingLogger());
    relay.handle("p", `CONNECTREQUEST 1 ${OFFER}`);
    scheduler.advance(500);
    url = TARGET.getJoinUrl(false);
    relay.handle("p", `CONNECTREQUEST 2 ${OFFER}`);
    scheduler.advance(500);
    assert.equal(transport.requests.map((r) => r.url), ["https://127.0.0.1:19132/v1/join/1", "http://127.0.0.1:19132/v1/join/2"], "urls");
    test.succeed();
});
