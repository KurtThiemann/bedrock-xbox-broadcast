import { registerAsync } from "@minecraft/server-gametest";
import { AuthServiceError } from "../../scripts/auth/AuthServiceError.ts";
import { ClockSyncTransport } from "../../scripts/auth/ClockSyncTransport.ts";
import { MinecraftSessionClient } from "../../scripts/auth/minecraft/MinecraftSessionClient.ts";
import { PlayFabClient } from "../../scripts/auth/playfab/PlayFabClient.ts";
import { XboxAuthClient } from "../../scripts/auth/xbox/XboxAuthClient.ts";
import { XboxClock } from "../../scripts/auth/xbox/XboxClock.ts";
import { XboxRequestSigner } from "../../scripts/auth/xbox/XboxRequestSigner.ts";
import { XboxToken } from "../../scripts/auth/xbox/XboxToken.ts";
import { XstsToken } from "../../scripts/auth/xbox/XstsToken.ts";
import { P256SigningKey } from "../../scripts/crypto/P256SigningKey.ts";
import { HttpResponse } from "../../scripts/net/HttpResponse.ts";
import { Base64 } from "../../scripts/util/Base64.ts";
import { Hex } from "../../scripts/util/Hex.ts";
import { FakeHttpTransport } from "../util/FakeHttpTransport.ts";
import { FakeScheduler } from "../util/FakeScheduler.ts";
import { TestAssertions } from "../util/TestAssertions.ts";
import { FakeAuthBackend } from "./FakeAuthBackend.ts";

const KEY = new P256SigningKey(Hex.decode("c9afa9d845ba75166b5c215767b1d6934e50c3db36e89b127b8a622b120f6721"));

function json(body: string | undefined): Record<string, unknown> {
    return JSON.parse(body ?? "{}") as Record<string, unknown>;
}

registerAsync("AuthClients", "device_and_sisu_requests_are_signed", async (test) => {
    const assert = new TestAssertions(test);
    const backend = new FakeAuthBackend();
    const signer = new XboxRequestSigner(KEY);
    const client = new XboxAuthClient(backend.transport, signer, new XboxClock(backend.scheduler));
    const device = await client.authenticateDevice(FakeAuthBackend.DEVICE_ID);
    await client.authorizeSisu("msa-access", device);

    const [deviceRequest, sisuRequest] = backend.transport.requests;
    const deviceBody = json(deviceRequest?.body);
    assert.equal(deviceBody, {
        Properties: { DeviceType: "Android", Id: `{${FakeAuthBackend.DEVICE_ID}}`, AuthMethod: "ProofOfPossession", ProofKey: signer.getProofKey() },
        RelyingParty: "http://auth.xboxlive.com",
        TokenType: "JWT",
    }, "device body");
    assert.equal(deviceRequest?.headers?.["x-xbl-contract-version"], "1", "device contract version");
    const sisuBody = json(sisuRequest?.body);
    assert.equal([sisuBody.AppId, sisuBody.AccessToken, sisuBody.DeviceToken, sisuBody.RelyingParty, sisuBody.Sandbox], ["0000000048183522", "t=msa-access", device.token, "https://multiplayer.minecraft.net/", "RETAIL"], "sisu body");

    for (const request of [deviceRequest, sisuRequest]) {
        const signature = Base64.decode(request?.headers?.Signature ?? "");
        assert.equal(signature.length, 4 + 8 + 64, "signature header length");
        const content = signer.signedContent("POST", request?.url ?? "", "", request?.body ?? "", signature.subarray(4, 12));
        test.assert(KEY.verify(signature.subarray(12), content), `signature of ${request?.url} does not verify`);
    }
    test.succeed();
}).maxTicks(200);

registerAsync("AuthClients", "parses_tokens_with_xbox_timestamps", async (test) => {
    const assert = new TestAssertions(test);
    const backend = new FakeAuthBackend();
    const client = new XboxAuthClient(backend.transport, new XboxRequestSigner(KEY), new XboxClock(backend.scheduler));
    const device = await client.authenticateDevice(FakeAuthBackend.DEVICE_ID);
    assert.equal(device.expiresAt, backend.scheduler.now() + 14 * 24 * FakeAuthBackend.HOUR, "device expiry");
    const xsts = await client.authorizeXsts(XboxAuthClient.XBOX_LIVE_RELYING_PARTY, device, new XboxToken("u", 0), new XboxToken("t", 0));
    assert.equal(xsts.getAuthorizationHeader(), `XBL3.0 x=2222;${xsts.token}`, "header");
    assert.equal(json(backend.transport.requests[1]?.body), {
        Properties: { SandboxId: "RETAIL", DeviceToken: device.token, UserTokens: ["u"], TitleToken: "t" },
        RelyingParty: "http://xboxlive.com",
        TokenType: "JWT",
    }, "xsts body");
    test.succeed();
}).maxTicks(200);

registerAsync("AuthClients", "xbox_errors", async (test) => {
    const assert = new TestAssertions(test);
    const scheduler = new FakeScheduler();
    const cases: [HttpResponse, string | undefined][] = [
        [new HttpResponse(401, "", [["X-Err", "2148916233"]]), "XO_E_ACCOUNT_CREATION_REQUIRED"],
        [FakeHttpTransport.json(401, { Identity: "0", XErr: 2148916238, Message: "", Redirect: "https://start.ui.xboxlive.com/AddChildToFamily" }), "XO_E_ACCOUNT_CHILD_NOT_IN_FAMILY"],
        [FakeHttpTransport.json(400, { XErr: 1 }), "XErr 1"],
        [new HttpResponse(500, "oops"), undefined],
    ];
    for (const [response, code] of cases) {
        const transport = new FakeHttpTransport().on("POST", XboxAuthClient.XSTS_URL, response);
        const client = new XboxAuthClient(transport, new XboxRequestSigner(KEY), new XboxClock(scheduler));
        try {
            await client.authorizeXsts(XboxAuthClient.XBOX_LIVE_RELYING_PARTY, new XboxToken("d", 0), new XboxToken("u", 0), new XboxToken("t", 0));
            test.fail("resolved");
        } catch (error) {
            test.assert(error instanceof AuthServiceError, `expected AuthServiceError, got ${String(error)}`);
            assert.equal((error as AuthServiceError).code, code, `code for HTTP ${response.status}`);
        }
    }
    test.succeed();
});

registerAsync("AuthClients", "signed_request_retried_after_clock_correction", async (test) => {
    const assert = new TestAssertions(test);
    const scheduler = new FakeScheduler(1_800_000_000_000);
    const clock = new XboxClock(scheduler);
    // The server is one hour ahead and refuses the first signature
    const serverDate = new Date(scheduler.now() + 3_600_000).toUTCString();
    let attempts = 0;
    const inner = new FakeHttpTransport().on("POST", XboxAuthClient.DEVICE_URL, () =>
        ++attempts === 1
            ? new HttpResponse(401, "", [["date", serverDate]])
            : FakeHttpTransport.json(200, { NotAfter: "2027-02-01T00:00:00.0000000Z", Token: "device", DisplayClaims: { xdi: { did: "x" } } }));
    const client = new XboxAuthClient(new ClockSyncTransport(inner, clock), new XboxRequestSigner(KEY), clock);
    const device = await client.authenticateDevice(FakeAuthBackend.DEVICE_ID);
    assert.equal(device.token, "device", "token");
    assert.equal(attempts, 2, "attempts");
    const second = Base64.decode(inner.requests[1]?.headers?.Signature ?? "");
    assert.equal(Hex.encode(second.subarray(4, 12)), Hex.encode(XboxRequestSigner.fileTime(scheduler.now() + 3_600_000)), "second signature uses server time");
    test.succeed();
}).maxTicks(200);

registerAsync("AuthClients", "playfab_and_minecraft", async (test) => {
    const assert = new TestAssertions(test);
    const backend = new FakeAuthBackend();
    const playFab = await new PlayFabClient(backend.transport).loginWithXbox(new XstsToken("pf", 0, "2222"));
    assert.equal(json(backend.transport.requests[0]?.body), {
        CreateAccount: true,
        InfoRequestParameters: { GetPlayerProfile: true, GetUserAccountInfo: true },
        TitleId: "20CA2",
        XboxToken: "XBL3.0 x=2222;pf",
    }, "playfab body");
    const session = await new MinecraftSessionClient(backend.transport).start(playFab, FakeAuthBackend.DEVICE_ID, "1.26.70");
    assert.equal(session.getPmid(), "pmid-1", "pmid");
    const body = json(backend.transport.requests[1]?.body) as { device: Record<string, unknown>; user: Record<string, unknown> };
    assert.equal([body.device.id, body.device.gameVersion, body.user.token, body.user.tokenType], ["5016a131ef844376b21b87971385b55d", "1.26.70", playFab.sessionTicket, "PlayFab"], "session body");

    const refused = new FakeHttpTransport().on("POST", PlayFabClient.LOGIN_URL, FakeHttpTransport.json(400, { code: 400, status: "BadRequest", error: "InvalidXboxLiveToken", errorCode: 1072, errorMessage: "Invalid token" }));
    await assert.rejects(AuthServiceError, new PlayFabClient(refused).loginWithXbox(new XstsToken("pf", 0, "2222")), "playfab error");
    test.succeed();
}).maxTicks(200);
