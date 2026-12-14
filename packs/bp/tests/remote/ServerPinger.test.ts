import { world } from "@minecraft/server";
import { registerAsync } from "@minecraft/server-gametest";
import { BroadcastConfig } from "../../scripts/config/BroadcastConfig.ts";
import { ServerVariableSource } from "../../scripts/config/ServerVariableSource.ts";
import { HttpError } from "../../scripts/net/HttpError.ts";
import { HttpErrorKind } from "../../scripts/net/HttpErrorKind.ts";
import { HttpResponse } from "../../scripts/net/HttpResponse.ts";
import { ServerNetHttpTransport } from "../../scripts/net/ServerNetHttpTransport.ts";
import { PingError } from "../../scripts/remote/PingError.ts";
import { RemoteTarget } from "../../scripts/remote/RemoteTarget.ts";
import { ServerPinger } from "../../scripts/remote/ServerPinger.ts";
import { FakeHttpTransport } from "../util/FakeHttpTransport.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

const TARGET = new RemoteTarget("192.0.2.1", 19132);
const STATUS = '{"protocol":2259,"version":"1.26.70"}';

const HTTPS = TARGET.getJoinUrl(true);
const HTTP = TARGET.getJoinUrl(false);
/** How BDS's HTTP client fails HTTPS to a plain-HTTP port, a timeout or a bad certificate */
const TLS_FAILED = new HttpError(HttpErrorKind.Failed, HTTPS, "Request failed (0x80004005)");

/** The URLs requested, in order. */
function urls(transport: FakeHttpTransport): string[] {
    return transport.requests.map((request) => request.url);
}

registerAsync("ServerPinger", "rejects_failed_responses", async (test) => {
    const assert = new TestAssertions(test);
    const cases: [string, HttpResponse][] = [
        ["status 0", new HttpResponse(0, "")],
        ["not found", new HttpResponse(404, "Not Found")],
        ["TLS required", new HttpResponse(426, "")],
        ["server error", new HttpResponse(500, STATUS)],
        ["redirect", new HttpResponse(301, "")],
        ["empty 200", new HttpResponse(200, "")],
    ];
    for (const [what, answer] of cases) {
        const transport = new FakeHttpTransport().on("GET", HTTPS, answer);
        await assert.rejects(PingError, new ServerPinger(transport).ping(TARGET), what);
        assert.equal(urls(transport), [HTTPS], `${what}: an answer over HTTPS is final`);
    }
    test.succeed();
});

registerAsync("ServerPinger", "reads_status_and_sends_accept", async (test) => {
    const assert = new TestAssertions(test);
    const transport = new FakeHttpTransport().on("GET", HTTPS, new HttpResponse(200, STATUS));
    const pinger = new ServerPinger(transport, 3);
    const status = await pinger.ping(TARGET);
    assert.equal(status.version, "1.26.70", "version");
    assert.equal(transport.requests, [{ method: "GET", url: HTTPS, headers: { Accept: "application/json" }, timeout: 3 }], "request");
    assert.equal(pinger.getJoinUrl(TARGET), HTTPS, "join URL");
    test.succeed();
});

registerAsync("ServerPinger", "falls_back_to_http", async (test) => {
    const assert = new TestAssertions(test);
    const transport = new FakeHttpTransport().on("GET", HTTPS, TLS_FAILED).on("GET", HTTP, new HttpResponse(200, STATUS));
    const pinger = new ServerPinger(transport);
    assert.equal(pinger.getJoinUrl(TARGET), HTTPS, "HTTPS before the first ping");
    await pinger.ping(TARGET);
    assert.equal(urls(transport), [HTTPS, HTTP], "HTTPS first");
    assert.equal(pinger.getJoinUrl(TARGET), HTTP, "remembers HTTP");
    await pinger.ping(TARGET);
    assert.equal(urls(transport), [HTTPS, HTTP, HTTP], "then pings over HTTP only");
    test.succeed();
});

registerAsync("ServerPinger", "no_fallback_when_refused", async (test) => {
    const assert = new TestAssertions(test);
    const transport = new FakeHttpTransport()
        .on("GET", HTTPS, new HttpError(HttpErrorKind.Refused, HTTPS, "Connection refused"))
        .on("GET", HTTP, new HttpResponse(200, STATUS));
    await assert.rejects(PingError, new ServerPinger(transport).ping(TARGET), "refused");
    assert.equal(urls(transport), [HTTPS], "nothing listens, so no HTTP attempt");
    test.succeed();
});

registerAsync("ServerPinger", "explains_redirects_to_https", async (test) => {
    const assert = new TestAssertions(test);
    const redirect = new HttpResponse(308, "", [["Location", HTTPS]]);
    const transport = new FakeHttpTransport().on("GET", HTTPS, TLS_FAILED).on("GET", HTTP, redirect);
    let message = "";
    await new ServerPinger(transport).ping(TARGET).catch((error: Error) => (message = error.message));
    assert.equal(
        message,
        `${HTTP} answered HTTP 308 (a redirect to ${HTTPS}); HTTPS failed: Request failed (0x80004005) (${HTTPS})`,
        "message",
    );
    const both = new FakeHttpTransport().on("GET", HTTPS, TLS_FAILED).on("GET", HTTP, new HttpError(HttpErrorKind.Failed, HTTP, "Request failed (0x80004005)"));
    await assert.rejects(PingError, new ServerPinger(both).ping(TARGET), "both fail");
    test.succeed();
});

registerAsync("ServerPinger", "finds_scheme_again_after_failure", async (test) => {
    const assert = new TestAssertions(test);
    let httpsWorks = false;
    let httpWorks = true;
    const transport = new FakeHttpTransport()
        .on("GET", HTTPS, () => (httpsWorks ? new HttpResponse(200, STATUS) : TLS_FAILED))
        .on("GET", HTTP, () => (httpWorks ? new HttpResponse(200, STATUS) : new HttpResponse(308, "", [["Location", HTTPS]])));
    const pinger = new ServerPinger(transport);
    await pinger.ping(TARGET);
    assert.equal(pinger.getJoinUrl(TARGET), HTTP, "HTTP at first");
    // The host moves to HTTPS only
    httpsWorks = true;
    httpWorks = false;
    await assert.rejects(PingError, pinger.ping(TARGET), "the remembered scheme stops working");
    assert.equal(pinger.getJoinUrl(TARGET), HTTPS, "forgotten");
    await pinger.ping(TARGET);
    assert.equal(urls(transport), [HTTPS, HTTP, HTTP, HTTPS], "next ping starts with HTTPS");
    assert.equal(pinger.getJoinUrl(TARGET), HTTPS, "remembers HTTPS");
    test.succeed();
});

// Pings the test server itself, at the address from the server variables
registerAsync("ServerPinger", "pings_this_server", async (test) => {
    const target = new BroadcastConfig(new ServerVariableSource()).getRemoteTarget();
    const pinger = new ServerPinger(new ServerNetHttpTransport());
    const status = await pinger.ping(target);
    // BDS speaks plain HTTP: HTTPS fails the TLS handshake and the pinger falls back
    test.assert(pinger.getJoinUrl(target) === target.getJoinUrl(false), `scheme ${pinger.getJoinUrl(target)}`);

    test.assert(status.protocol > 0, `protocol ${status.protocol}`);
    test.assert(/^\d+\.\d+\.\d+/.test(status.version), `version ${status.version}`);
    test.assert(status.name !== "", "no server name");
    test.assert(status.level !== "", "no level name");
    test.assert(status.maxPlayers > 0, `maxPlayers ${status.maxPlayers}`);
    new TestAssertions(test).equal(status.players, world.getAllPlayers().length, "players");
    test.succeed();
}).maxTicks(200);

registerAsync("ServerPinger", "fails_for_unreachable_server", async (test) => {
    const pinger = new ServerPinger(new ServerNetHttpTransport(), 2);
    await new TestAssertions(test).rejects(PingError, pinger.ping(new RemoteTarget("127.0.0.1", 1)), "port 1");
    test.succeed();
}).maxTicks(200);
