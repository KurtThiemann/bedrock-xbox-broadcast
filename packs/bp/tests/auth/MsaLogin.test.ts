import { registerAsync } from "@minecraft/server-gametest";
import { AuthServiceError } from "../../scripts/auth/AuthServiceError.ts";
import { DeviceCodeLogin } from "../../scripts/auth/msa/DeviceCodeLogin.ts";
import type { LoginPrompt } from "../../scripts/auth/msa/LoginPrompt.ts";
import { MsaClient } from "../../scripts/auth/msa/MsaClient.ts";
import type { MsaDeviceCode } from "../../scripts/auth/msa/MsaDeviceCode.ts";
import { MsaToken } from "../../scripts/auth/msa/MsaToken.ts";
import type { HttpRequestSpec } from "../../scripts/net/HttpTransport.ts";
import { FakeHttpTransport } from "../util/FakeHttpTransport.ts";
import { FakeScheduler } from "../util/FakeScheduler.ts";
import { TestAssertions } from "../util/TestAssertions.ts";

class RecordingPrompt implements LoginPrompt {
    readonly codes: string[] = [];
    signedInCount = 0;
    showCode(code: MsaDeviceCode): void {
        this.codes.push(code.userCode);
    }
    signedIn(): void {
        this.signedInCount++;
    }
}

const DEVICE_CODE = { device_code: "DC1", user_code: "ABCD1234", verification_uri: "https://www.microsoft.com/link", interval: 5, expires_in: 900 };
const TOKEN = { token_type: "bearer", expires_in: 86400, scope: "service::user.auth.xboxlive.com::MBI_SSL", access_token: "EwA-access", refresh_token: "M.C5-refresh", user_id: "u" };
const pending = FakeHttpTransport.json(400, { error: "authorization_pending", error_description: "The user hasn't finished authenticating." });

function bodyOf(request: HttpRequestSpec | undefined): string | undefined {
    return request?.body;
}

registerAsync("MsaLogin", "device_code_flow", async (test) => {
    const assert = new TestAssertions(test);
    const scheduler = new FakeScheduler();
    let polls = 0;
    const transport = new FakeHttpTransport()
        .on("POST", MsaClient.DEVICE_CODE_URL, FakeHttpTransport.json(200, DEVICE_CODE))
        .on("POST", MsaClient.TOKEN_URL, () => (++polls < 3 ? pending : FakeHttpTransport.json(200, TOKEN)));
    const prompt = new RecordingPrompt();
    const start = scheduler.now();
    const token = await new DeviceCodeLogin(new MsaClient(transport, scheduler), scheduler, prompt).login();

    assert.equal(token.toJSON(), { accessToken: "EwA-access", refreshToken: "M.C5-refresh", expiresAt: scheduler.now() + 86_400_000 }, "token");
    assert.equal(prompt.codes, ["ABCD1234"], "code shown once");
    assert.equal(prompt.signedInCount, 1, "signed in");
    assert.equal(scheduler.now() - start, 15_000, "polled every 5 s");
    assert.equal(bodyOf(transport.requests[0]), "client_id=0000000048183522&scope=service%3A%3Auser.auth.xboxlive.com%3A%3AMBI_SSL&response_type=device_code", "device code body");
    assert.equal(bodyOf(transport.requests[1]), "client_id=0000000048183522&grant_type=device_code&device_code=DC1", "poll body");
    assert.equal(transport.requests[1]?.headers?.["Content-Type"], "application/x-www-form-urlencoded", "form content type");
    test.succeed();
});

registerAsync("MsaLogin", "expired_code_gets_replaced", async (test) => {
    const assert = new TestAssertions(test);
    const scheduler = new FakeScheduler();
    let codes = 0;
    const transport = new FakeHttpTransport()
        .on("POST", MsaClient.DEVICE_CODE_URL, () => FakeHttpTransport.json(200, { ...DEVICE_CODE, user_code: `CODE${++codes}`, expires_in: 12 }))
        .on("POST", MsaClient.TOKEN_URL, (request) =>
            request.body?.includes("device_code=DC1") && codes < 2
                ? FakeHttpTransport.json(400, { error: "expired_token", error_description: "expired" })
                : codes < 2 ? pending : FakeHttpTransport.json(200, TOKEN));
    const prompt = new RecordingPrompt();
    await new DeviceCodeLogin(new MsaClient(transport, scheduler), scheduler, prompt).login();
    assert.equal(prompt.codes, ["CODE1", "CODE2"], "codes shown");
    test.succeed();
});

registerAsync("MsaLogin", "slow_down_and_network_errors", async (test) => {
    const assert = new TestAssertions(test);
    const scheduler = new FakeScheduler();
    const answers = [
        FakeHttpTransport.json(400, { error: "slow_down", error_description: "slow down" }),
        FakeHttpTransport.json(503, { error: "temporarily_unavailable", error_description: "busy" }),
        FakeHttpTransport.json(200, TOKEN),
    ];
    const transport = new FakeHttpTransport()
        .on("POST", MsaClient.DEVICE_CODE_URL, FakeHttpTransport.json(200, DEVICE_CODE))
        .on("POST", MsaClient.TOKEN_URL, () => answers.shift() ?? pending);
    await new DeviceCodeLogin(new MsaClient(transport, scheduler), scheduler, new RecordingPrompt()).login();
    assert.equal(scheduler.delays, [5000, 10_000, DeviceCodeLogin.RETRY_DELAY_MS, 10_000], "poll, slow down, retry after 503, poll");
    test.succeed();
});

registerAsync("MsaLogin", "declined_login_fails", async (test) => {
    const scheduler = new FakeScheduler();
    const transport = new FakeHttpTransport()
        .on("POST", MsaClient.DEVICE_CODE_URL, FakeHttpTransport.json(200, DEVICE_CODE))
        .on("POST", MsaClient.TOKEN_URL, FakeHttpTransport.json(400, { error: "authorization_declined", error_description: "no" }));
    await new TestAssertions(test).rejects(AuthServiceError, new DeviceCodeLogin(new MsaClient(transport, scheduler), scheduler, new RecordingPrompt()).login(), "declined");
    test.succeed();
});

registerAsync("MsaLogin", "refresh", async (test) => {
    const assert = new TestAssertions(test);
    const scheduler = new FakeScheduler();
    const transport = new FakeHttpTransport().on("POST", MsaClient.TOKEN_URL, FakeHttpTransport.json(200, { ...TOKEN, refresh_token: undefined }));
    const client = new MsaClient(transport, scheduler);
    const refreshed = await client.refresh(new MsaToken("old", "M.C5-old", 0));
    assert.equal(refreshed.refreshToken, "M.C5-old", "keeps the refresh token when none is returned");
    assert.equal(transport.requests[0]?.body, "client_id=0000000048183522&scope=service%3A%3Auser.auth.xboxlive.com%3A%3AMBI_SSL&grant_type=refresh_token&refresh_token=M.C5-old", "body");

    const revoked = new FakeHttpTransport().on("POST", MsaClient.TOKEN_URL, FakeHttpTransport.json(400, { error: "invalid_grant", error_description: "The token was revoked." }));
    try {
        await new MsaClient(revoked, scheduler).refresh(new MsaToken("old", "M.C5-old", 0));
        test.fail("resolved");
    } catch (error) {
        test.assert(error instanceof AuthServiceError && error.isInvalidGrant(), `expected invalid_grant, got ${String(error)}`);
    }
    test.succeed();
});
