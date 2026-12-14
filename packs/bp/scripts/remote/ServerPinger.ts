import { HttpError } from "../net/HttpError.ts";
import { HttpErrorKind } from "../net/HttpErrorKind.ts";
import type { HttpTransport } from "../net/HttpTransport.ts";
import type { HttpResponse } from "../net/HttpResponse.ts";
import { PingError } from "./PingError.ts";
import type { RemoteTarget } from "./RemoteTarget.ts";
import { ServerStatus } from "./ServerStatus.ts";

/**
 * Asks a server's NetherNet HTTP signaling for its status. Tries HTTPS first and plain HTTP only when HTTPS got no
 * answer (BDS itself speaks plain HTTP, hosts in front of it may redirect to HTTPS), and remembers the scheme that
 * worked until it stops working.
 */
export class ServerPinger {
    /** Seconds to wait for an answer by default. */
    static readonly DEFAULT_TIMEOUT = 5;

    /** Per target address: whether HTTPS worked last time (false: plain HTTP did) */
    private readonly schemes = new Map<string, boolean>();

    /** @param timeout Seconds to wait for an answer */
    constructor(
        private readonly transport: HttpTransport,
        private readonly timeout = ServerPinger.DEFAULT_TIMEOUT,
    ) {}

    /** The join URL with the scheme that last worked; HTTPS before the first successful ping. */
    getJoinUrl(target: RemoteTarget): string {
        return target.getJoinUrl(this.schemes.get(target.getAddress()) ?? true);
    }

    /**
     * @throws PingError if the server can't be reached or doesn't answer with a NetherNet status
     */
    async ping(target: RemoteTarget): Promise<ServerStatus> {
        const key = target.getAddress();
        const remembered = this.schemes.get(key);
        if (remembered !== undefined) {
            try {
                return this.readResponse(await this.request(target, remembered), target.getJoinUrl(remembered));
            } catch (error) {
                // Find the scheme again next time: the server may have changed
                this.schemes.delete(key);
                throw error;
            }
        }
        const secureUrl = target.getJoinUrl(true);
        let httpsFailure: string;
        try {
            // Any answer over HTTPS is final, whatever it says
            const status = this.readResponse(await this.request(target, true), secureUrl);
            this.schemes.set(key, true);
            return status;
        } catch (error) {
            if (!(error instanceof HttpError)) {
                throw error;
            }
            if (error.kind === HttpErrorKind.Refused) {
                // Nothing listens, so plain HTTP would only be refused as well
                throw new PingError(`Could not reach ${secureUrl}: ${error.message}`, { cause: error });
            }
            httpsFailure = error.message;
        }
        const plainUrl = target.getJoinUrl(false);
        let response: HttpResponse;
        try {
            response = await this.request(target, false);
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error);
            throw new PingError(`Could not reach ${secureUrl} (${httpsFailure}) or ${plainUrl} (${reason})`, { cause: error });
        }
        try {
            const status = this.readResponse(response, plainUrl);
            this.schemes.set(key, false);
            return status;
        } catch (error) {
            throw error instanceof PingError ? new PingError(`${error.message}; HTTPS failed: ${httpsFailure}`, { cause: error }) : error;
        }
    }

    /** @throws HttpError if no answer arrived */
    private request(target: RemoteTarget, secure: boolean): Promise<HttpResponse> {
        return this.transport.send({
            method: "GET",
            url: target.getJoinUrl(secure),
            headers: { Accept: "application/json" },
            timeout: this.timeout,
        });
    }

    /** @throws PingError if the answer to `GET /v1/join` isn't a NetherNet status */
    private readResponse(response: HttpResponse, url: string): ServerStatus {
        const status = response.status;
        if (status === 0) {
            // The HTTP client may report a failed connection as status 0 instead of rejecting
            throw new PingError(`Could not reach ${url}`);
        }
        if (status === 404) {
            throw new PingError(`${url} does not serve NetherNet (HTTP 404)`);
        }
        if (status === 426) {
            throw new PingError(`${url} requires TLS`);
        }
        if (status >= 300 && status < 400) {
            const location = response.getHeader("location");
            throw new PingError(`${url} answered HTTP ${status}${location ? ` (a redirect to ${location})` : ""}`);
        }
        if (!response.isSuccess()) {
            throw new PingError(`${url} answered HTTP ${status}`);
        }
        return ServerStatus.fromJson(response.body, url);
    }
}
