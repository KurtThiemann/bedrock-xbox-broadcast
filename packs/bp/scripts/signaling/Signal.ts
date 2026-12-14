/** A NetherNet negotiation message: `<TYPE> <connectionId> <payload>`. */
export class Signal {
    static readonly CONNECT_REQUEST = "CONNECTREQUEST";
    static readonly CONNECT_RESPONSE = "CONNECTRESPONSE";
    static readonly CANDIDATE_ADD = "CANDIDATEADD";
    static readonly CONNECT_ERROR = "CONNECTERROR";

    constructor(
        readonly type: string,
        /** Chosen by the client per connection attempt; printable ASCII without spaces */
        readonly connectionId: string,
        /** An SDP, a candidate line or an error code */
        readonly payload: string,
    ) {}

    /** @returns undefined unless it has a type and a printable connection ID */
    static parse(raw: string): Signal | undefined {
        const first = raw.indexOf(" ");
        if (first <= 0) {
            return undefined;
        }
        const second = raw.indexOf(" ", first + 1);
        const connectionId = second < 0 ? raw.slice(first + 1) : raw.slice(first + 1, second);
        // The ID is echoed into logs and back to the client, so control characters are refused
        if (!/^[!-~]+$/.test(connectionId)) {
            return undefined;
        }
        return new Signal(raw.slice(0, first), connectionId, second < 0 ? "" : raw.slice(second + 1));
    }

    toString(): string {
        return `${this.type} ${this.connectionId} ${this.payload}`;
    }
}
