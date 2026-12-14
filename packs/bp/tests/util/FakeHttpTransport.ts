import { HttpResponse } from "../../scripts/net/HttpResponse.ts";
import type { HttpRequestSpec, HttpTransport } from "../../scripts/net/HttpTransport.ts";

type Responder = (request: HttpRequestSpec) => HttpResponse | Error;

/** Answers requests from a list of routes and records every request, in place of the network. */
export class FakeHttpTransport implements HttpTransport {
    readonly requests: HttpRequestSpec[] = [];
    private readonly routes: { method: string; url: string | RegExp; respond: Responder }[] = [];

    /** Answers `method url` (exact string, or pattern) with a fixed response, an error, or a function. */
    on(method: string, url: string | RegExp, answer: HttpResponse | Error | Responder): this {
        const respond = typeof answer === "function" ? answer : () => answer;
        this.routes.push({ method, url, respond });
        return this;
    }

    /** Shorthand for a JSON response. */
    static json(status: number, body: unknown, headers: Record<string, string> = {}): HttpResponse {
        return new HttpResponse(status, JSON.stringify(body), Object.entries({ "content-type": "application/json", ...headers }));
    }

    async send(request: HttpRequestSpec): Promise<HttpResponse> {
        this.requests.push(request);
        const route = this.routes.find(
            (r) => r.method === request.method && (typeof r.url === "string" ? r.url === request.url : r.url.test(request.url)),
        );
        if (!route) {
            return new HttpResponse(404, `no fake route for ${request.method} ${request.url}`);
        }
        const answer = route.respond(request);
        if (answer instanceof Error) {
            throw answer;
        }
        return answer;
    }
}
