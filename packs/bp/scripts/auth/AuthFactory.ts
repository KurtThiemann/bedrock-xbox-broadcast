import type { P256SigningKey } from "../crypto/P256SigningKey.ts";
import type { HttpTransport } from "../net/HttpTransport.ts";
import type { EncryptedStateStore } from "../storage/EncryptedStateStore.ts";
import type { Scheduler } from "../util/Scheduler.ts";
import { AuthManager } from "./AuthManager.ts";
import { ClockSyncTransport } from "./ClockSyncTransport.ts";
import { MinecraftSessionClient } from "./minecraft/MinecraftSessionClient.ts";
import { DeviceCodeLogin } from "./msa/DeviceCodeLogin.ts";
import type { LoginPrompt } from "./msa/LoginPrompt.ts";
import { MsaClient } from "./msa/MsaClient.ts";
import { PlayFabClient } from "./playfab/PlayFabClient.ts";
import { XboxAuthClient } from "./xbox/XboxAuthClient.ts";
import { XboxClock } from "./xbox/XboxClock.ts";
import { XboxProfileClient } from "./xbox/XboxProfileClient.ts";
import { XboxRequestSigner } from "./xbox/XboxRequestSigner.ts";

/** What an {@link AuthManager} is built from. */
export interface AuthSetup {
    transport: HttpTransport;
    scheduler: Scheduler;
    store: EncryptedStateStore;
    deviceKey: P256SigningKey;
    deviceId: string;
    prompt: LoginPrompt;
    onLoadError?: (error: Error) => void;
}

/** Wires the auth clients together. */
export class AuthFactory {
    static create(setup: AuthSetup): AuthManager {
        const clock = new XboxClock(setup.scheduler);
        const transport = new ClockSyncTransport(setup.transport, clock);
        const msa = new MsaClient(transport, setup.scheduler);
        return new AuthManager(
            {
                msa,
                login: new DeviceCodeLogin(msa, setup.scheduler, setup.prompt),
                xbox: new XboxAuthClient(transport, new XboxRequestSigner(setup.deviceKey), clock),
                profile: new XboxProfileClient(transport),
                playFab: new PlayFabClient(transport),
                minecraft: new MinecraftSessionClient(transport),
            },
            setup.store,
            setup.scheduler,
            setup.deviceId,
            setup.onLoadError,
        );
    }
}
