import { HttpErrorKind } from "./HttpErrorKind.ts";

/** An HTTP request got no response. */
export class HttpError extends Error {
    constructor(
        readonly kind: HttpErrorKind,
        readonly url: string,
        message: string,
        options?: ErrorOptions,
    ) {
        super(`${message} (${url})`, options);
        this.name = "HttpError";
    }

    /** Whether trying again later may help. */
    isTransient(): boolean {
        return this.kind !== HttpErrorKind.NotAllowed;
    }
}
