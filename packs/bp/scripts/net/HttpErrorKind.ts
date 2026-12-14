/** Why an HTTP request got no response. */
export enum HttpErrorKind {
    /** Nothing listens on the port. */
    Refused = "refused",
    /** The URL isn't allowed by the server's script config, or needs TLS. */
    NotAllowed = "not-allowed",
    /** Too many requests in flight. */
    Limit = "limit",
    /** Anything else, including timeouts: the engine reports those as a generic failure. */
    Failed = "failed",
}
