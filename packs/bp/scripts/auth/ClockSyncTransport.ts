import type { HttpResponse } from "../net/HttpResponse.ts";
import type { HttpRequestSpec, HttpTransport } from "../net/HttpTransport.ts";
import type { XboxClock } from "./xbox/XboxClock.ts";

/** Passes requests on, and feeds every response's `Date` header to the Xbox clock. */
export class ClockSyncTransport implements HttpTransport {
    constructor(
        private readonly inner: HttpTransport,
        private readonly clock: XboxClock,
    ) {}

    async send(request: HttpRequestSpec): Promise<HttpResponse> {
        const response = await this.inner.send(request);
        this.clock.observe(response.getHeader("date"));
        return response;
    }
}
