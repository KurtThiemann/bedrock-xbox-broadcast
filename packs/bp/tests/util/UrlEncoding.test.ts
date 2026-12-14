import { register } from "@minecraft/server-gametest";
import { UrlEncoding } from "../../scripts/util/UrlEncoding.ts";
import { TestAssertions } from "./TestAssertions.ts";

register("UrlEncoding", "encodes_params", (test) => {
    const assert = new TestAssertions(test);
    // The device code request body the probe sent successfully
    assert.equal(
        UrlEncoding.encodeParams([
            ["client_id", "0000000048183522"],
            ["scope", "service::user.auth.xboxlive.com::MBI_SSL"],
            ["response_type", "device_code"],
        ]),
        "client_id=0000000048183522&scope=service%3A%3Auser.auth.xboxlive.com%3A%3AMBI_SSL&response_type=device_code",
        "form body",
    );
    assert.equal(UrlEncoding.encodeParams({ "a b": "c&d=é" }), "a%20b=c%26d%3D%C3%A9", "special characters");
    assert.equal(UrlEncoding.encodeParams({}), "", "empty");
    test.succeed();
});

register("UrlEncoding", "appends_query", (test) => {
    const assert = new TestAssertions(test);
    assert.equal(UrlEncoding.withQuery("http://h/v1/join", { id: "1", platform: "-1" }), "http://h/v1/join?id=1&platform=-1", "no query");
    assert.equal(UrlEncoding.withQuery("http://h/p?a=1", { b: "2" }), "http://h/p?a=1&b=2", "existing query");
    assert.equal(UrlEncoding.withQuery("http://h/p", {}), "http://h/p", "no params");
    test.succeed();
});
