import { registerAsync } from "@minecraft/server-gametest";
import { HttpError } from "../../scripts/net/HttpError.ts";
import { HttpErrorKind } from "../../scripts/net/HttpErrorKind.ts";
import { ServerNetHttpTransport } from "../../scripts/net/ServerNetHttpTransport.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

// Against this server's own NetherNet HTTP signaling, the one HTTP server every test run has

registerAsync("ServerNetHttpTransport", "reads_status_body_and_headers", async (test) => {
    const assert = new TestAssertions(test);
    const response = await new ServerNetHttpTransport().send({
        method: "GET",
        url: "http://127.0.0.1:19132/v1/join",
        headers: { Accept: "application/json" },
    });
    assert.equal(response.status, 200, "status");
    test.assert(response.isSuccess(), "isSuccess");
    test.assert(typeof (response.json() as { version?: unknown }).version === "string", `body ${response.body}`);
    const contentType = response.getHeader("Content-Type");
    test.assert(contentType !== undefined, "no content-type header");
    assert.equal(response.getHeader("CONTENT-TYPE"), contentType, "header lookup ignores case");
    assert.equal(response.getHeader("x-not-sent"), undefined, "missing header");
    test.succeed();
}).maxTicks(200);

registerAsync("ServerNetHttpTransport", "error_status_resolves", async (test) => {
    const response = await new ServerNetHttpTransport().send({ method: "GET", url: "http://127.0.0.1:19132/no-such-path" });
    new TestAssertions(test).equal(response.status, 404, "status");
    test.assert(!response.isSuccess(), "isSuccess");
    test.succeed();
}).maxTicks(200);

registerAsync("ServerNetHttpTransport", "refused_connection", async (test) => {
    try {
        await new ServerNetHttpTransport().send({ method: "GET", url: "http://127.0.0.1:1/", timeout: 2 });
        test.fail("resolved");
    } catch (error) {
        test.assert(error instanceof HttpError, `expected HttpError, got ${String(error)}`);
        new TestAssertions(test).equal((error as HttpError).kind, HttpErrorKind.Refused, "kind");
        test.assert((error as HttpError).isTransient(), "refused should be transient");
    }
    test.succeed();
}).maxTicks(200);
