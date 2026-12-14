import { HttpError } from "../../net/HttpError.ts";
import type { Scheduler } from "../../util/Scheduler.ts";
import { AuthServiceError } from "../AuthServiceError.ts";
import type { LoginPrompt } from "./LoginPrompt.ts";
import type { MsaClient } from "./MsaClient.ts";
import type { MsaDeviceCode } from "./MsaDeviceCode.ts";
import type { MsaToken } from "./MsaToken.ts";

/**
 * Signs a Microsoft account in with a device code, for as long as it takes: an expired code is replaced by a new one,
 * and network failures are retried.
 */
export class DeviceCodeLogin {
    /** Wait after a failed request before trying again. */
    static readonly RETRY_DELAY_MS = 30_000;
    /** Added to the poll interval when the service says `slow_down`. */
    static readonly SLOW_DOWN_MS = 5_000;

    constructor(
        private readonly client: MsaClient,
        private readonly scheduler: Scheduler,
        private readonly prompt: LoginPrompt,
    ) {}

    /** @throws AuthServiceError if the user declines, or the service refuses for good */
    async login(): Promise<MsaToken> {
        for (;;) {
            let code;
            try {
                code = await this.client.requestDeviceCode();
            } catch (error) {
                await this.waitAfter(error);
                continue;
            }
            this.prompt.showCode(code);
            const token = await this.poll(code);
            if (token) {
                this.prompt.signedIn();
                return token;
            }
        }
    }

    /** @returns The token, or undefined when the code expired */
    private async poll(code: MsaDeviceCode): Promise<MsaToken | undefined> {
        let interval = code.intervalMs;
        while (this.scheduler.now() < code.expiresAt) {
            await this.scheduler.delay(interval);
            try {
                const token = await this.client.pollDeviceCode(code);
                if (token) {
                    return token;
                }
            } catch (error) {
                if (error instanceof AuthServiceError && error.code === "expired_token") {
                    return undefined;
                }
                if (error instanceof AuthServiceError && error.code === "slow_down") {
                    interval += DeviceCodeLogin.SLOW_DOWN_MS;
                    continue;
                }
                await this.waitAfter(error);
            }
        }
        return undefined;
    }

    /** Waits before a retry, or rethrows when retrying can't help. */
    private async waitAfter(error: unknown): Promise<void> {
        const transient = (error instanceof HttpError && error.isTransient()) || (error instanceof AuthServiceError && error.isTransient());
        if (!transient) {
            throw error;
        }
        await this.scheduler.delay(DeviceCodeLogin.RETRY_DELAY_MS);
    }
}
