import { register } from "@minecraft/server-gametest";
import { PingError } from "../../scripts/remote/PingError.ts";
import { ServerStatus } from "../../scripts/remote/ServerStatus.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

// What BDS 1.26.70 answers
const BDS_BODY =
    '{"name":"xbox-broadcast test","protocol":2259,"version":"1.26.70","level":"world","players":0,"maxPlayers":10,"gameType":0}';

register("ServerStatus", "reads_bds_status", (test) => {
    new TestAssertions(test).equal(
        ServerStatus.fromJson(BDS_BODY),
        new ServerStatus("xbox-broadcast test", 2259, "1.26.70", "world", 0, 10, 0, false, false),
        "status",
    );
    test.succeed();
});

register("ServerStatus", "reads_optional_fields", (test) => {
    const assert = new TestAssertions(test);
    const full = ServerStatus.fromJson(
        '{"dataVersion":1,"name":"N","protocol":1,"version":"1.0.0","level":"L","players":3,"maxPlayers":20,' +
            '"gameType":1,"editor":true,"hardcore":true,"onlineAuth":true,"nonce":"x","transportLayer":2,"connection":7}',
    );
    assert.equal(full, new ServerStatus("N", 1, "1.0.0", "L", 3, 20, 1, true, true), "full");
    assert.equal(
        ServerStatus.fromJson('{"protocol":1,"version":"1.0.0"}'),
        new ServerStatus("", 1, "1.0.0", "", 0, 0, 0, false, false),
        "minimal",
    );
    assert.equal(
        ServerStatus.fromJson('{"protocol":1,"version":"1.0.0","players":-1,"maxPlayers":"10","name":5}'),
        new ServerStatus("", 1, "1.0.0", "", 0, 0, 0, false, false),
        "wrong types",
    );
    test.succeed();
});

register("ServerStatus", "rejects_invalid_bodies", (test) => {
    const assert = new TestAssertions(test);
    const cases: [string, string][] = [
        ["empty body", ""],
        ["not JSON", "<html></html>"],
        ["array", "[]"],
        ["null", "null"],
        ["no protocol", '{"version":"1.26.70"}'],
        ["string protocol", '{"protocol":"2259","version":"1.26.70"}'],
        ["zero protocol", '{"protocol":0,"version":"1.26.70"}'],
        ["no version", '{"protocol":2259}'],
        ["empty version", '{"protocol":2259,"version":""}'],
    ];
    for (const [what, body] of cases) {
        assert.throws(PingError, () => ServerStatus.fromJson(body), what);
    }
    test.succeed();
});
