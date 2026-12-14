/** A server couldn't be pinged or didn't answer with a NetherNet status. */
export class PingError extends Error {
    constructor(message: string, options?: { cause?: unknown }) {
        super(message, options);
        this.name = "PingError";
    }
}
