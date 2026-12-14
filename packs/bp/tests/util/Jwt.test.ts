import { register } from "@minecraft/server-gametest";
import { Jwt } from "../../scripts/util/Jwt.ts";
import { JwtFormatError } from "../../scripts/util/JwtFormatError.ts";
import { TestAssertions } from "./TestAssertions.ts";

// {"alg":"ES384","typ":"JWT"}.{"pmid":"abc-123","exp":1800000000,"name":"Ünï"}, encoded by Node
const TOKEN =
    "eyJhbGciOiJFUzM4NCIsInR5cCI6IkpXVCJ9.eyJwbWlkIjoiYWJjLTEyMyIsImV4cCI6MTgwMDAwMDAwMCwibmFtZSI6IsOcbsOvIn0.c2ln";

register("Jwt", "reads_claims", (test) => {
    const assert = new TestAssertions(test);
    const jwt = Jwt.parse(TOKEN);
    assert.equal(jwt.header.alg, "ES384", "header");
    assert.equal(jwt.getStringClaim("pmid"), "abc-123", "pmid");
    assert.equal(jwt.getStringClaim("name"), "Ünï", "non-ASCII claim");
    assert.equal(jwt.getExpiry(), 1800000000000, "expiry");
    assert.equal(Jwt.parse(`MCToken ${TOKEN}`).getStringClaim("pmid"), "abc-123", "with scheme");
    test.succeed();
});

register("Jwt", "rejects_bad_tokens", (test) => {
    const assert = new TestAssertions(test);
    const jwt = Jwt.parse(TOKEN);
    assert.throws(JwtFormatError, () => jwt.getStringClaim("missing"), "missing claim");
    assert.throws(JwtFormatError, () => jwt.getStringClaim("exp"), "number claim");
    for (const bad of ["", "a.b", "a.b.c.d", "!!.e30.x", "WzFd.e30.x"]) {
        assert.throws(JwtFormatError, () => Jwt.parse(bad), JSON.stringify(bad));
    }
    test.succeed();
});
