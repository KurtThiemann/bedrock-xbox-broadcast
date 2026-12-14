import { HttpError } from "../net/HttpError.ts";
import type { HttpTransport } from "../net/HttpTransport.ts";
import type { Logger } from "../util/Logger.ts";
import type { Scheduler } from "../util/Scheduler.ts";
import { OfferSdp } from "./OfferSdp.ts";
import { PendingOffer } from "./PendingOffer.ts";
import { Signal } from "./Signal.ts";

/** Where answers go: the signaling connection. */
export interface SignalSender {
    /** @throws WebSocketError if not connected */
    send(to: string, networkId: string, signal: string): void;
}

/**
 * Relays friends' join offers to the server's HTTP signaling: collects an offer and its trickled candidates, POSTs
 * the complete offer to `/v1/join/<connectionId>`, and sends the server's answer back as `CONNECTRESPONSE`. The game
 * traffic then goes straight between the player and the server.
 */
export class JoinRelay {
    /** Relay this long after the last candidate… */
    static readonly GATHER_QUIET_MS = 500;
    /** …but no later than this after the offer. */
    static readonly GATHER_MAX_MS = 3000;
    /** Seconds the server has to answer. */
    static readonly TIMEOUT = 10;
    /** `CONNECTERROR` codes the client shows as InitialConnection-81 (session not found) and -84 (connect request). */
    static readonly ERROR_SERVER_NOT_FOUND = 1;
    static readonly ERROR_CONNECT_REQUEST = 6;

    private readonly offers = new Map<string, PendingOffer>();

    constructor(
        private readonly transport: HttpTransport,
        private readonly signaling: SignalSender,
        private readonly scheduler: Scheduler,
        /** The server's `/v1/join` URL, with the scheme that works (`ServerPinger.getJoinUrl`) */
        private readonly joinUrl: () => string,
        /** Our NetherNet ID, as advertised in the session */
        private readonly networkId: string,
        private readonly logger: Logger,
        private readonly allowIpv6 = false,
    ) {}

    /** Takes a signal from a player. */
    handle(from: string, raw: string): void {
        const signal = Signal.parse(raw);
        if (signal === undefined) {
            return;
        }
        switch (signal.type) {
            case Signal.CONNECT_REQUEST: {
                this.offers.get(signal.connectionId)?.cancel();
                const offer = new PendingOffer(from, signal.connectionId, signal.payload);
                this.offers.set(signal.connectionId, offer);
                offer.setTimers(this.quietTimer(offer), this.scheduler.timeout(() => void this.relay(offer), JoinRelay.GATHER_MAX_MS));
                break;
            }
            case Signal.CANDIDATE_ADD: {
                // Candidates after the relay are dropped: the server already has the ones it needs
                const offer = this.offers.get(signal.connectionId);
                if (offer !== undefined && offer.sender === from) {
                    offer.addCandidate(signal.payload);
                    offer.setTimers(this.quietTimer(offer));
                }
                break;
            }
            case Signal.CONNECT_ERROR: {
                const offer = this.offers.get(signal.connectionId);
                if (offer !== undefined && offer.sender === from) {
                    offer.cancel();
                    this.offers.delete(signal.connectionId);
                }
                break;
            }
        }
    }

    /** Drops offers still collecting candidates. */
    stop(): void {
        for (const offer of this.offers.values()) {
            offer.cancel();
        }
        this.offers.clear();
    }

    private quietTimer(offer: PendingOffer) {
        return this.scheduler.timeout(() => void this.relay(offer), JoinRelay.GATHER_QUIET_MS);
    }

    private async relay(offer: PendingOffer): Promise<void> {
        // The other timer may have relayed it already, or a newer offer replaced it
        if (this.offers.get(offer.connectionId) !== offer) {
            return;
        }
        this.offers.delete(offer.connectionId);
        offer.cancel();
        const sdp = this.allowIpv6 ? offer.complete() : OfferSdp.withoutIpv6Candidates(offer.complete());
        const url = `${this.joinUrl()}/${encodeURIComponent(offer.connectionId)}`;
        let answer: string;
        try {
            const response = await this.transport.send({
                method: "POST",
                url,
                headers: { "Content-Type": "application/sdp", Accept: "application/sdp" },
                body: sdp,
                timeout: JoinRelay.TIMEOUT,
            });
            if (!response.isSuccess() || !response.body.startsWith("v=")) {
                const reason = response.body.replace(/[^ -~]/g, " ").trim().slice(0, 200);
                this.fail(offer, JoinRelay.ERROR_CONNECT_REQUEST, `the server answered HTTP ${response.status}${reason ? `: ${reason}` : " without an SDP answer"}`);
                return;
            }
            answer = response.body;
        } catch (error) {
            const reason = error instanceof HttpError ? error.message : String(error);
            this.fail(offer, JoinRelay.ERROR_SERVER_NOT_FOUND, `the server can't be reached: ${reason}`);
            return;
        }
        try {
            this.signaling.send(offer.sender, this.networkId, new Signal(Signal.CONNECT_RESPONSE, offer.connectionId, answer).toString());
        } catch (error) {
            this.logger.warn("Couldn't send the server's answer to a joining player", error);
            return;
        }
        this.logger.info(`Relayed a join to the server (${offer.getCandidateCount()} trickled candidates).`);
    }

    private fail(offer: PendingOffer, code: number, reason: string): void {
        this.logger.error(`A player couldn't join: ${reason}`);
        try {
            this.signaling.send(offer.sender, this.networkId, new Signal(Signal.CONNECT_ERROR, offer.connectionId, String(code)).toString());
        } catch {
            // The player times out instead
        }
    }
}
