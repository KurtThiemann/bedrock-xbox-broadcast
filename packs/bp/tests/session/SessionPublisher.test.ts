import { registerAsync } from "@minecraft/server-gametest";
import { PresenceClient } from "../../scripts/session/PresenceClient.ts";
import { RtaClient } from "../../scripts/session/RtaClient.ts";
import { SessionDirectoryClient } from "../../scripts/session/SessionDirectoryClient.ts";
import { SessionPublisher } from "../../scripts/session/SessionPublisher.ts";
import { SignalingClient } from "../../scripts/signaling/SignalingClient.ts";
import { TestAssertions } from "../util/TestAssertions.ts";
import { FakeXboxServices } from "./FakeXboxServices.ts";

const HOST = FakeXboxServices.HOST_XUID;

/** A signed-in account with a started publisher, and the log emptied. */
async function started(services = new FakeXboxServices()) {
    const manager = await services.signIn();
    const publisher = services.createPublisher(manager);
    await publisher.start();
    await services.advance(publisher, 0);
    return { services, manager, publisher };
}

registerAsync("SessionPublisher", "publishes_session", async (test) => {
    const assert = new TestAssertions(test);
    const { services, publisher } = await started();
    const socket = services.rta();
    assert.equal(socket.url, RtaClient.URL, "RTA url");
    test.assert(socket.headers.Authorization?.startsWith("XBL3.0 x=2222;xbl-") === true, `RTA auth ${socket.headers.Authorization}`);
    const session = services.current();
    assert.equal(session.id, publisher.getSession()?.id, "handle points at the session");
    test.assert(/^[0-9a-f-]{36}$/.test(session.id), session.id);
    const custom = session.body.properties.custom;
    assert.equal(session.body.members?.me.properties.system.connection, "conn-1", "member connection");
    assert.equal([custom.hostName, custom.worldName, custom.MemberCount, custom.MaxMemberCount], ["My Server", "world", 3, 10], "server info");
    assert.equal(custom.SupportedConnections[0]?.PmsgId, "pmid-1", "pmid");
    const id = custom.SupportedConnections[0]?.NetherNetId ?? 0;
    test.assert(Number.isSafeInteger(id) && id > 0, `NetherNet ID ${id}`);
    assert.equal(services.heartbeats.length, 1, "online status set");
    const request = services.transport.requests.find((r) => r.url === SessionDirectoryClient.HANDLES_URL);
    assert.equal(request?.headers?.["x-xbl-contract-version"], "107", "contract");
    assert.equal(services.logger.take(), ['info: Broadcasting "My Server" to the friends of AltAccount.'], "log");
    publisher.stop();
    test.succeed();
});

registerAsync("SessionPublisher", "updates_every_interval", async (test) => {
    const assert = new TestAssertions(test);
    const { services, publisher } = await started();
    services.logger.take();
    services.status.players = 5;
    services.status.name = "Renamed";
    await services.advance(publisher, 29_999);
    assert.equal(services.countPuts(), 1, "not before the interval");
    await services.advance(publisher, 1);
    assert.equal(services.countPuts(), 2, "after 30 s");
    const custom = services.current().body.properties.custom;
    assert.equal([custom.hostName, custom.MemberCount], ["Renamed", 5], "new info");
    assert.equal(services.handles.length, 1, "same session, no new handle");
    await services.advance(publisher, 30_000);
    assert.equal(services.countPuts(), 3, "every interval");
    assert.equal(services.heartbeats.length, 2, "heartbeat after X-Heartbeat-After (60 s)");
    assert.equal(services.logger.take(), [], "updates are quiet");
    publisher.stop();
    await services.advance(publisher, 120_000);
    assert.equal([services.countPuts(), services.heartbeats.length], [3, 2], "nothing after stop");
    test.assert(!services.rta().isOpen() && !services.signaling().isOpen(), "sockets closed");
    test.succeed();
});

registerAsync("SessionPublisher", "keeps_session_while_server_unreachable", async (test) => {
    const assert = new TestAssertions(test);
    const { services, publisher } = await started();
    services.logger.take();
    services.pingFails = true;
    await services.advance(publisher, 30_000);
    await services.advance(publisher, 30_000);
    assert.equal(services.countPuts(), 1, "no updates without a status");
    const warnings = services.logger.take("warn");
    test.assert(warnings.length === 1 && warnings[0]!.includes("Can't reach the server"), warnings.join("\n"));
    services.pingFails = false;
    await services.advance(publisher, 30_000);
    assert.equal(services.countPuts(), 2, "updates again");
    assert.equal(services.logger.take(), ["info: The server answers again."], "recovery logged");
    publisher.stop();
    test.succeed();
});

registerAsync("SessionPublisher", "gives_members_nonces", async (test) => {
    const assert = new TestAssertions(test);
    const { services, publisher } = await started();
    const id = services.current().id;
    services.sessions.get(id)!.guests.push("2535400000000002");
    services.tapSession();
    await publisher.idle();
    assert.equal(services.countRequests("GET", FakeXboxServices.SESSION_URL), 1, "members read");
    const nonces = services.current().body.properties.custom.nonces;
    assert.equal(Object.keys(nonces), ["2535400000000002"], "nonce for the guest");
    test.assert(/^[0-9a-f]{16}$/.test(nonces["2535400000000002"]!), JSON.stringify(nonces));
    assert.equal(services.countPuts(), 2, "session updated");

    services.tapSession();
    await publisher.idle();
    assert.equal(services.countPuts(), 2, "no update without changes");

    services.sessions.get(id)!.guests.length = 0;
    services.tapSession();
    await publisher.idle();
    assert.equal([services.countPuts(), services.current().body.properties.custom.nonces], [3, {}], "nonce removed when the guest left");
    publisher.stop();
    test.succeed();
});

registerAsync("SessionPublisher", "rotates_before_full", async (test) => {
    const assert = new TestAssertions(test);
    const { services, publisher } = await started();
    services.logger.take();
    const old = services.current().id;
    const guests = services.sessions.get(old)!.guests;
    for (let i = 0; i < SessionPublisher.ROTATE_MEMBER_COUNT - 2; i++) {
        guests.push(`25354000000001${String(i).padStart(2, "0")}`);
    }
    await services.advance(publisher, 30_000);
    assert.equal(services.handles.length, 1, "27 members: no rotation");
    guests.push("2535400000000199");
    await services.advance(publisher, 30_000);
    assert.equal(services.handles.length, 2, "28 members: new handle");
    const next = services.current();
    test.assert(next.id !== old && publisher.getSession()?.id === next.id, "moved to a new session");
    assert.equal([next.guests.length, next.body.properties.custom.nonces], [0, {}], "fresh session");
    assert.equal(next.body.members?.me.properties.system.connection, "conn-1", "same RTA connection");
    assert.equal(services.logger.take(), ["info: Moved to a new session; the old one had 28 members."], "log");
    test.assert(!services.sessions.get(old)!.closed, "old session open during the grace period");
    await services.advance(publisher, SessionPublisher.ROTATE_GRACE_MS);
    test.assert(services.sessions.get(old)!.closed, "old session closed after it");
    test.assert(!services.sessions.get(next.id)!.closed, "new session open");
    publisher.stop();
    test.succeed();
});

registerAsync("SessionPublisher", "republishes_after_connection_loss", async (test) => {
    const assert = new TestAssertions(test);
    const { services, publisher } = await started();
    services.logger.take();
    const old = services.current().id;
    services.rta().drop();
    await publisher.idle();
    assert.equal([services.webSockets.to(RtaClient.URL).length, services.webSockets.to(SignalingClient.URL).length], [2, 2], "reconnected both");
    const next = services.current();
    test.assert(next.id !== old, "new session");
    assert.equal(next.body.members?.me.properties.system.connection, "conn-2", "new connection ID");
    assert.equal(services.logger.take(), ["warn: Lost the connection to Xbox Live, publishing the session again."], "log");
    await services.advance(publisher, 30_000);
    assert.equal(services.handles.length, 2, "then updates normally");
    publisher.stop();
    test.succeed();
});

registerAsync("SessionPublisher", "retries_with_growing_delays", async (test) => {
    const assert = new TestAssertions(test);
    const services = new FakeXboxServices();
    services.failNext("POST handle", 503, 503, 503);
    const manager = await services.signIn();
    const publisher = services.createPublisher(manager);
    await publisher.start();
    test.assert(publisher.getSession() === undefined, "not published");
    const errors = () => services.logger.take("error").map((line) => line.replace(/: Xbox Live.*/, ""));
    assert.equal(errors(), ["error: Couldn't publish the session, trying again in 5 s"], "first failure");
    test.assert(!services.rta().isOpen() && !services.signaling().isOpen(), "sockets closed after a failure");
    await services.advance(publisher, 5_000);
    assert.equal(errors(), ["error: Couldn't publish the session, trying again in 10 s"], "second failure");
    await services.advance(publisher, 10_000);
    assert.equal(errors(), ["error: Couldn't publish the session, trying again in 20 s"], "third failure");
    await services.advance(publisher, 19_999);
    assert.equal(services.handles.length, 0, "waits the full delay");
    await services.advance(publisher, 1);
    assert.equal([services.handles.length, services.webSockets.to(RtaClient.URL).length], [1, 4], "published on the fourth try");
    test.assert(!services.webSockets.sockets.slice(0, -2).some((socket) => socket.isOpen()), "failed attempts' sockets closed");
    test.assert(services.rta().isOpen() && services.signaling().isOpen(), "last attempt's sockets open");
    test.assert(publisher.getSession()?.id === services.current().id, "session set");
    publisher.stop();
    test.succeed();
});

registerAsync("SessionPublisher", "republishes_after_update_failures", async (test) => {
    const assert = new TestAssertions(test);
    const { services, publisher } = await started();
    services.logger.take();
    services.failNext("PUT session", 500, 500, 500);
    await services.advance(publisher, 30_000);
    await services.advance(publisher, 30_000);
    assert.equal(services.logger.take("warn").length, 2, "two warnings");
    await services.advance(publisher, 30_000);
    const errors = services.logger.take("error");
    test.assert(errors.length === 1 && errors[0]!.includes("failed 3 times"), errors.join("\n"));
    assert.equal(services.handles.length, 2, "published again");
    publisher.stop();
    test.succeed();
});

registerAsync("SessionPublisher", "republishes_for_new_device_token", async (test) => {
    const assert = new TestAssertions(test);
    const { services, manager, publisher } = await started();
    services.logger.take();
    manager.signOut();
    await services.advance(publisher, 30_000);
    assert.equal(services.auth.codesShown.length, 2, "signed in again");
    assert.equal(services.handles.length, 2, "published again");
    test.assert(services.logger.take("info").includes("info: The device token changed, publishing the session again."), "log");
    publisher.stop();
    test.succeed();
});

registerAsync("SessionPublisher", "warns_about_hidden_presence", async (test) => {
    const assert = new TestAssertions(test);
    const services = new FakeXboxServices();
    services.sharePresence = "Blocked";
    const { publisher } = await started(services);
    const warnings = services.logger.take("warn");
    test.assert(warnings.length === 1 && warnings[0]!.includes('"Only me"'), warnings.join("\n"));
    assert.equal(services.countRequests("GET", PresenceClient.PRIVACY_URL), 1, "checked once");
    publisher.stop();
    test.succeed();
});

registerAsync("SessionPublisher", "connects_signaling_first", async (test) => {
    const assert = new TestAssertions(test);
    const { services, publisher } = await started();
    assert.equal(services.webSockets.sockets.map((socket) => socket.url), [SignalingClient.URL, RtaClient.URL], "order");
    const signaling = services.signaling();
    test.assert(signaling.headers.Authorization?.startsWith("MCToken ") === true, `signaling auth ${signaling.headers.Authorization}`);
    test.assert(/^[0-9a-f-]{36}$/.test(signaling.headers["session-id"] ?? "") && /^[0-9a-f-]{36}$/.test(signaling.headers["request-id"] ?? ""), JSON.stringify(signaling.headers));
    publisher.stop();
    test.succeed();
});

registerAsync("SessionPublisher", "republishes_after_signaling_loss", async (test) => {
    const assert = new TestAssertions(test);
    const { services, publisher } = await started();
    services.logger.take();
    services.signaling().drop();
    await publisher.idle();
    assert.equal(services.logger.take(), ["warn: Lost the connection to Minecraft's signaling service, publishing the session again."], "log");
    assert.equal([services.handles.length, services.webSockets.to(SignalingClient.URL).length], [2, 2], "published again");
    test.assert(!services.webSockets.to(RtaClient.URL)[0]!.isOpen(), "old RTA socket closed");

    // A silent service is caught by the keepalive: the second ping finds the first unanswered
    services.signalingAnswers = false;
    services.scheduler.advance(SignalingClient.PING_INTERVAL_MS * 2);
    // The reconnect is queued; let the service answer it
    services.signalingAnswers = true;
    await publisher.idle();
    assert.equal(services.logger.take("warn"), ["warn: Lost the connection to Minecraft's signaling service, publishing the session again."], "silent service");
    assert.equal([services.webSockets.to(SignalingClient.URL).length, services.handles.length], [3, 3], "reconnected and published");
    publisher.stop();
    test.succeed();
});

registerAsync("SessionPublisher", "reports_members", async (test) => {
    const assert = new TestAssertions(test);
    const services = new FakeXboxServices();
    const manager = await services.signIn();
    const publisher = services.createPublisher(manager);
    const reports: string[][] = [];
    publisher.onMembers((xuids) => reports.push([...xuids]));
    await publisher.start();
    services.sessions.get(services.current().id)!.guests.push("2535400000000007");
    services.tapSession();
    await publisher.idle();
    assert.equal(reports, [[], ["2535400000000007"]], "guests only, on publish and on changes");
    publisher.stop();
    test.succeed();
});
