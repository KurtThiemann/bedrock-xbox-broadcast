/** A server's NetherNet HTTP signaling endpoint: its host and TCP port. */
export class RemoteTarget {
    constructor(
        readonly host: string,
        readonly port: number,
    ) {}

    /** `host:port`, with IPv6 hosts in brackets. */
    getAddress(): string {
        const host = this.host.includes(":") ? `[${this.host}]` : this.host;
        return `${host}:${this.port}`;
    }

    /**
     * The status and join URL. BDS itself serves plain HTTP; hosts in front of it may serve HTTPS only.
     *
     * @param secure HTTPS or HTTP
     */
    getJoinUrl(secure: boolean): string {
        return `${secure ? "https" : "http"}://${this.getAddress()}/v1/join`;
    }

    equals(other: RemoteTarget): boolean {
        return this.host === other.host && this.port === other.port;
    }

    toString(): string {
        return this.getAddress();
    }
}
