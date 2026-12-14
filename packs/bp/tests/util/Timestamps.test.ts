import { register } from "@minecraft/server-gametest";
import { Timestamps } from "../../scripts/util/Timestamps.ts";
import { TestAssertions } from "./TestAssertions.ts";

register("Timestamps", "parses_iso", (test) => {
    const assert = new TestAssertions(test);
    const base = Date.UTC(2026, 11, 28, 12, 0, 0);
    assert.equal(Timestamps.parseIso("2026-12-28T12:00:00Z"), base, "no fraction");
    assert.equal(Timestamps.parseIso("2026-12-28T12:00:00.1234567Z"), base + 123, "7 digits (Xbox)");
    assert.equal(Timestamps.parseIso("2026-12-28T12:00:00.5Z"), base + 500, "1 digit");
    assert.equal(Timestamps.parseIso("2026-12-28T13:30:00+01:30"), base, "positive offset");
    assert.equal(Timestamps.parseIso("2026-12-28T10:00:00-0200"), base, "negative offset without colon");
    for (const bad of ["", "2026-12-28", "2026-12-28T12:00:00", "yesterday"]) {
        assert.throws(RangeError, () => Timestamps.parseIso(bad), JSON.stringify(bad));
    }
    test.succeed();
});

register("Timestamps", "parses_http_date", (test) => {
    const assert = new TestAssertions(test);
    assert.equal(Timestamps.parseHttpDate("Mon, 14 Dec 2026 12:48:47 GMT"), Date.UTC(2026, 11, 14, 12, 48, 47), "date");
    for (const bad of ["", "14 Dec 2026 12:48:47 GMT", "Mon, 14 Foo 2026 12:48:47 GMT"]) {
        assert.throws(RangeError, () => Timestamps.parseHttpDate(bad), JSON.stringify(bad));
    }
    test.succeed();
});
