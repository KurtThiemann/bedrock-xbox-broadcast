import { register } from "@minecraft/server-gametest";
import { RemoteTarget } from "../../scripts/remote/RemoteTarget.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

register("RemoteTarget", "builds_join_url", (test) => {
    const assert = new TestAssertions(test);
    assert.equal(new RemoteTarget("127.0.0.1", 19132).getJoinUrl(false), "http://127.0.0.1:19132/v1/join", "IPv4");
    assert.equal(new RemoteTarget("mc.example.com", 19200).getJoinUrl(true), "https://mc.example.com:19200/v1/join", "name, HTTPS");
    assert.equal(new RemoteTarget("::1", 19140).getJoinUrl(false), "http://[::1]:19140/v1/join", "IPv6");
    test.succeed();
});

register("RemoteTarget", "compares_by_value", (test) => {
    const target = new RemoteTarget("127.0.0.1", 19132);
    test.assert(target.equals(new RemoteTarget("127.0.0.1", 19132)), "same host and port");
    test.assert(!target.equals(new RemoteTarget("127.0.0.1", 19133)), "other port");
    test.assert(!target.equals(new RemoteTarget("localhost", 19132)), "other host");
    test.succeed();
});
