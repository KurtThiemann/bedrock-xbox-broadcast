import type { HttpResponse } from "./HttpResponse.ts";

export type HttpMethod = "GET" | "POST" | "PUT" | "DELETE";

/** One HTTP request. Header names are sent as given. */
export interface HttpRequestSpec {
    method: HttpMethod;
    url: string;
    headers?: Readonly<Record<string, string>>;
    body?: string;
    /** Seconds; the transport's default when left out. */
    timeout?: number;
}

/** Sends HTTP requests. Error statuses resolve normally; only transport failures reject. */
export interface HttpTransport {
    /** @throws HttpError if no response arrived */
    send(request: HttpRequestSpec): Promise<HttpResponse>;
}
