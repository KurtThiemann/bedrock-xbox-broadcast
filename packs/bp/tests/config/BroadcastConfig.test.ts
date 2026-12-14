import { register } from "@minecraft/server-gametest";
import { BroadcastConfig } from "../../scripts/config/BroadcastConfig.ts";
import { ConfigError } from "../../scripts/config/ConfigError.ts";
import { ServerVariableSource } from "../../scripts/config/ServerVariableSource.ts";
import { RemoteTarget } from "../../scripts/remote/RemoteTarget.ts";
import { StaticVariableSource } from "../util/StaticVariableSource.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

function configWith(values: Record<string, unknown>): BroadcastConfig {
    return new BroadcastConfig(new StaticVariableSource(values));
}

const defaults = new RemoteTarget(BroadcastConfig.DEFAULT_REMOTE_ADDRESS, BroadcastConfig.DEFAULT_REMOTE_PORT);

register("BroadcastConfig", "auto_uses_defaults", (test) => {
    const assert = new TestAssertions(test);
    assert.equal(configWith({}).getRemoteTarget(), defaults, "unset");
    assert.equal(configWith({ "remote-address": "auto", "remote-port": "auto" }).getRemoteTarget(), defaults, "auto");
    assert.equal(configWith({ "remote-address": " AUTO ", "remote-port": "Auto" }).getRemoteTarget(), defaults, "AUTO");
    assert.equal(configWith({ "remote-address": null, "remote-port": null }).getRemoteTarget(), defaults, "null");
    test.succeed();
});

register("BroadcastConfig", "overrides_address_and_port", (test) => {
    const assert = new TestAssertions(test);
    assert.equal(
        configWith({ "remote-address": "10.0.0.5", "remote-port": 19200 }).getRemoteTarget(),
        new RemoteTarget("10.0.0.5", 19200),
        "number port",
    );
    assert.equal(
        configWith({ "remote-address": " mc.example.com ", "remote-port": "19200" }).getRemoteTarget(),
        new RemoteTarget("mc.example.com", 19200),
        "string port",
    );
    assert.equal(
        configWith({ "remote-port": 25565 }).getRemoteTarget(),
        new RemoteTarget(BroadcastConfig.DEFAULT_REMOTE_ADDRESS, 25565),
        "only port",
    );
    test.succeed();
});

register("BroadcastConfig", "strips_ipv6_brackets", (test) => {
    const assert = new TestAssertions(test);
    assert.equal(configWith({ "remote-address": "[::1]" }).getRemoteAddress(), "::1", "brackets");
    assert.equal(configWith({ "remote-address": "::1" }).getRemoteAddress(), "::1", "no brackets");
    test.succeed();
});

register("BroadcastConfig", "rejects_invalid_values", (test) => {
    const assert = new TestAssertions(test);
    for (const port of [0, 65536, -1, 1.5, "abc", "19132a", "", true, {}]) {
        assert.throws(ConfigError, () => configWith({ "remote-port": port }).getRemotePort(), `port ${JSON.stringify(port)}`);
    }
    for (const address of ["", "   ", "a b", "host/path", "user@host", 42, []]) {
        assert.throws(
            ConfigError,
            () => configWith({ "remote-address": address }).getRemoteAddress(),
            `address ${JSON.stringify(address)}`,
        );
    }
    test.succeed();
});

// The test server sets both in .bah/servers.json, which bah writes to config/default/variables.json
register("BroadcastConfig", "reads_server_variables", (test) => {
    const source = new ServerVariableSource();
    test.assert(source.has(BroadcastConfig.REMOTE_ADDRESS), `${BroadcastConfig.REMOTE_ADDRESS} is not configured`);
    test.assert(source.has(BroadcastConfig.REMOTE_PORT), `${BroadcastConfig.REMOTE_PORT} is not configured`);
    new TestAssertions(test).equal(
        new BroadcastConfig(source).getRemoteTarget(),
        new RemoteTarget(String(source.get(BroadcastConfig.REMOTE_ADDRESS)), Number(source.get(BroadcastConfig.REMOTE_PORT))),
        "target",
    );
    test.succeed();
});

register("BroadcastConfig", "secret", (test) => {
    const assert = new TestAssertions(test);
    const secret = "0123456789abcdef0123456789abcdef";
    assert.equal(configWith({ "broadcast-secret": `  ${secret}\n` }).getSecret(), secret, "trimmed");
    assert.throws(ConfigError, () => configWith({}).getSecret(), "unset");
    assert.throws(ConfigError, () => configWith({ "broadcast-secret": secret.slice(1) }).getSecret(), "31 characters");
    assert.throws(ConfigError, () => configWith({ "broadcast-secret": `   ${secret.slice(1)}   ` }).getSecret(), "short with spaces");
    assert.throws(ConfigError, () => configWith({ "broadcast-secret": 12345 }).getSecret(), "number");
    test.succeed();
});

register("BroadcastConfig", "update_interval", (test) => {
    const assert = new TestAssertions(test);
    assert.equal(configWith({}).getUpdateInterval(), 30, "default");
    assert.equal(configWith({ "update-interval": 20 }).getUpdateInterval(), 20, "minimum");
    assert.equal(configWith({ "update-interval": " 45 " }).getUpdateInterval(), 45, "string");
    for (const value of [19, 0, -30, 30.5, "abc", "", true, "1e2"]) {
        assert.throws(ConfigError, () => configWith({ "update-interval": value }).getUpdateInterval(), JSON.stringify(value));
    }
    test.succeed();
});

register("BroadcastConfig", "friend_settings", (test) => {
    const assert = new TestAssertions(test);
    assert.equal(configWith({}).getAutoFriend(), true, "auto-friend default");
    assert.equal([true, "true", " FALSE ", false].map((value) => configWith({ "auto-friend": value }).getAutoFriend()), [true, true, false, false], "auto-friend values");
    assert.throws(ConfigError, () => configWith({ "auto-friend": "yes" }).getAutoFriend(), "auto-friend yes");
    assert.equal(configWith({}).getFriendExpiryDays(), undefined, "expiry off by default");
    assert.equal([0, "0", 15, " 30 "].map((value) => configWith({ "friend-expiry-days": value }).getFriendExpiryDays()), [undefined, undefined, 15, 30], "expiry values");
    for (const value of [-1, 1.5, "abc", true]) {
        assert.throws(ConfigError, () => configWith({ "friend-expiry-days": value }).getFriendExpiryDays(), JSON.stringify(value));
    }
    test.succeed();
});
