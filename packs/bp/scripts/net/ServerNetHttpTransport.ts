import {
    HttpHeader,
    HttpRequest,
    HttpRequestLimitExceededError,
    HttpRequestMethod,
    InternalHttpRequestError,
    TLSOnlyError,
    UriNotAllowedError,
    http,
} from "@minecraft/server-net";
import { HttpError } from "./HttpError.ts";
import { HttpErrorKind } from "./HttpErrorKind.ts";
import { HttpResponse } from "./HttpResponse.ts";
import type { HttpMethod, HttpRequestSpec, HttpTransport } from "./HttpTransport.ts";

/** HTTP over `@minecraft/server-net`. It doesn't follow redirects. */
export class ServerNetHttpTransport implements HttpTransport {
    /** Seconds to wait for a response when a request doesn't say. */
    static readonly DEFAULT_TIMEOUT = 10;

    /** `InternalHttpRequestError.errorCode` for a refused connection (ECONNREFUSED). */
    static readonly CONNECTION_REFUSED = 111;

    private static readonly METHODS: Record<HttpMethod, HttpRequestMethod> = {
        GET: HttpRequestMethod.Get,
        POST: HttpRequestMethod.Post,
        PUT: HttpRequestMethod.Put,
        DELETE: HttpRequestMethod.Delete,
    };

    constructor(private readonly defaultTimeout = ServerNetHttpTransport.DEFAULT_TIMEOUT) {}

    async send(spec: HttpRequestSpec): Promise<HttpResponse> {
        const request = new HttpRequest(spec.url)
            .setMethod(ServerNetHttpTransport.METHODS[spec.method])
            .setTimeout(spec.timeout ?? this.defaultTimeout)
            .setHeaders(Object.entries(spec.headers ?? {}).map(([name, value]) => new HttpHeader(name, value)));
        if (spec.body !== undefined) {
            request.setBody(spec.body);
        }
        try {
            const response = await http.request(request);
            return new HttpResponse(
                response.status,
                response.body,
                response.headers.map((header) => [header.key, String(header.value)] as const),
            );
        } catch (error) {
            throw ServerNetHttpTransport.toHttpError(error, spec.url);
        }
    }

    private static toHttpError(error: unknown, url: string): HttpError {
        const options = { cause: error };
        if (error instanceof InternalHttpRequestError) {
            return error.errorCode === ServerNetHttpTransport.CONNECTION_REFUSED
                ? new HttpError(HttpErrorKind.Refused, url, "Connection refused", options)
                : new HttpError(HttpErrorKind.Failed, url, `Request failed (${error.errorMessage})`, options);
        }
        if (error instanceof UriNotAllowedError || error instanceof TLSOnlyError) {
            return new HttpError(HttpErrorKind.NotAllowed, url, `Not allowed by the server's script config: ${error.message}`, options);
        }
        if (error instanceof HttpRequestLimitExceededError) {
            return new HttpError(HttpErrorKind.Limit, url, "Too many requests in flight", options);
        }
        const reason = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        return new HttpError(HttpErrorKind.Failed, url, reason, options);
    }
}
