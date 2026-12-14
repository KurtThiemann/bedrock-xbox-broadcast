import { registerAsync } from "@minecraft/server-gametest";
import { AuthManager } from "../../scripts/auth/AuthManager.ts";
import { MinecraftSessionClient } from "../../scripts/auth/minecraft/MinecraftSessionClient.ts";
import { MsaClient } from "../../scripts/auth/msa/MsaClient.ts";
import { PlayFabClient } from "../../scripts/auth/playfab/PlayFabClient.ts";
import { XboxAuthClient } from "../../scripts/auth/xbox/XboxAuthClient.ts";
import { XboxProfileClient } from "../../scripts/auth/xbox/XboxProfileClient.ts";
import { HttpResponse } from "../../scripts/net/HttpResponse.ts";
import { FakeHttpTransport } from "../util/FakeHttpTransport.ts";
import { TestAssertions } from "../util/TestAssertions.ts";
import { FakeAuthBackend } from "./FakeAuthBackend.ts";

const VERSION = "1.26.70";
const H = FakeAuthBackend.HOUR;
const URLS = {
    code: MsaClient.DEVICE_CODE_URL,
    token: MsaClient.TOKEN_URL,
    device: XboxAuthClient.DEVICE_URL,
    sisu: XboxAuthClient.SISU_URL,
    xsts: XboxAuthClient.XSTS_URL,
    profile: XboxProfileClient.URL,
    playFab: PlayFabClient.LOGIN_URL,
    minecraft: MinecraftSessionClient.URL,
};

/** Requests per service since the last reset, for services that got any. */
function calls(backend: FakeAuthBackend): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [name, url] of Object.entries(URLS)) {
        if (backend.countOf(url) > 0) {
            out[name] = backend.countOf(url);
        }
    }
    backend.resetCounts();
    return out;
}

registerAsync("AuthManager", "first_sign_in", async (test) => {
    const assert = new TestAssertions(test);
    const backend = new FakeAuthBackend();
    const credentials = await backend.createManager().getCredentials(VERSION);
    assert.equal(backend.codesShown, ["CODE1234"], "code shown");
    assert.equal(calls(backend), { code: 1, token: 1, device: 1, sisu: 1, xsts: 2, profile: 1, playFab: 1, minecraft: 1 }, "calls");
    assert.equal([credentials.profile.gamertag, credentials.profile.xuid], ["AltAccount", "2535400000000001"], "profile");
    test.assert(credentials.getXboxLiveHeader().startsWith("XBL3.0 x=2222;xbl-"), credentials.getXboxLiveHeader());
    assert.equal(credentials.minecraft.getPmid(), "pmid-1", "pmid");
    test.succeed();
});

registerAsync("AuthManager", "restart_uses_stored_tokens", async (test) => {
    const assert = new TestAssertions(test);
    const backend = new FakeAuthBackend();
    const first = await backend.createManager().getCredentials(VERSION);
    calls(backend);
    backend.scheduler.advance(H);
    const second = await backend.createManager().getCredentials(VERSION);
    assert.equal(calls(backend), {}, "no requests after a restart");
    assert.equal(second.getXboxLiveHeader(), first.getXboxLiveHeader(), "same token");
    test.succeed();
});

registerAsync("AuthManager", "renews_what_expires", async (test) => {
    const assert = new TestAssertions(test);
    const backend = new FakeAuthBackend();
    const manager = backend.createManager();
    await manager.getCredentials(VERSION);
    calls(backend);

    // The Minecraft session lasts 2 h and is renewed 10 min early
    backend.scheduler.advance(H + 49 * 60_000);
    await manager.getCredentials(VERSION);
    assert.equal(calls(backend), {}, "nothing at 1:49");
    backend.scheduler.advance(2 * 60_000);
    await manager.getCredentials(VERSION);
    assert.equal(calls(backend), { minecraft: 1 }, "Minecraft session at 1:51");

    // User, title and XSTS tokens last 16 h; the Microsoft token, PlayFab and the device token outlast them
    backend.scheduler.advance(14 * H);
    await manager.getCredentials(VERSION);
    assert.equal(calls(backend), { sisu: 1, xsts: 2, minecraft: 1 }, "Xbox tokens at 15:51");

    // The Microsoft token and PlayFab last 24 h
    backend.scheduler.advance(8 * H);
    await manager.getCredentials(VERSION);
    assert.equal(calls(backend), { token: 1, playFab: 1, minecraft: 1 }, "Microsoft token and PlayFab at 23:51");

    await manager.getCredentials("1.26.80");
    assert.equal(calls(backend), { minecraft: 1 }, "new game version");
    test.succeed();
});

registerAsync("AuthManager", "revoked_refresh_token_signs_in_again", async (test) => {
    const assert = new TestAssertions(test);
    const backend = new FakeAuthBackend();
    const manager = backend.createManager();
    await manager.getCredentials(VERSION);
    calls(backend);
    backend.scheduler.advance(24 * H);
    backend.overrides.set(URLS.token, [FakeHttpTransport.json(400, { error: "invalid_grant", error_description: "The user could not be authenticated." })]);
    const credentials = await manager.getCredentials(VERSION);
    assert.equal(backend.codesShown, ["CODE1234", "CODE1234"], "code shown again");
    assert.equal(calls(backend), { code: 1, token: 2, device: 1, sisu: 1, xsts: 2, profile: 1, playFab: 1, minecraft: 1 }, "everything again");
    assert.equal(credentials.profile.gamertag, "AltAccount", "signed in");
    test.succeed();
});

registerAsync("AuthManager", "rejected_xbox_token_is_replaced_once", async (test) => {
    const assert = new TestAssertions(test);
    const backend = new FakeAuthBackend();
    const manager = backend.createManager();
    await manager.getCredentials(VERSION);
    calls(backend);
    // XSTS expires; the cached device token turns out to be invalid
    backend.scheduler.advance(15 * H + 51 * 60_000);
    backend.overrides.set(XboxAuthClient.XBOX_LIVE_RELYING_PARTY, [new HttpResponse(401, "", [["X-Err", String(0x8015dc23)]])]);
    await manager.getCredentials(VERSION);
    assert.equal(calls(backend), { device: 1, sisu: 2, xsts: 3, minecraft: 1 }, "device token obtained again");
    test.succeed();
});

registerAsync("AuthManager", "concurrent_calls_share_one_sign_in", async (test) => {
    const assert = new TestAssertions(test);
    const backend = new FakeAuthBackend();
    const manager = backend.createManager();
    const [a, b] = await Promise.all([manager.getCredentials(VERSION), manager.getCredentials(VERSION)]);
    assert.equal(backend.codesShown.length, 1, "one code");
    assert.equal(a.getXboxLiveHeader(), b.getXboxLiveHeader(), "same credentials");
    test.succeed();
});

registerAsync("AuthManager", "unreadable_state_signs_in_again", async (test) => {
    const assert = new TestAssertions(test);
    const backend = new FakeAuthBackend();
    await backend.createManager().getCredentials(VERSION);
    const chunk = [...backend.storage.values.keys()].find((name) => name.startsWith(`xbox-broadcast:${AuthManager.STATE_KEY}.`)) as string;
    const original = backend.storage.values.get(chunk) as string;
    backend.storage.values.set(chunk, (original[0] === "A" ? "B" : "A") + original.slice(1));
    const errors: Error[] = [];
    await backend.createManager((error) => errors.push(error)).getCredentials(VERSION);
    assert.equal(errors.length, 1, "load error reported");
    assert.equal(backend.codesShown.length, 2, "signed in again");
    test.succeed();
});

registerAsync("AuthManager", "sign_out", async (test) => {
    const assert = new TestAssertions(test);
    const backend = new FakeAuthBackend();
    const manager = backend.createManager();
    await manager.getCredentials(VERSION);
    manager.signOut();
    assert.equal(backend.storage.values.size, 0, "stored tokens removed");
    await manager.getCredentials(VERSION);
    assert.equal(backend.codesShown.length, 2, "signed in again");
    test.succeed();
});
