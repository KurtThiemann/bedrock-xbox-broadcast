import { registerAsync } from "@minecraft/server-gametest";
import { SigningBenchmark } from "./SigningBenchmark.ts";

// Run on its own for clean numbers: bah test P256Signing:benchmark
registerAsync("P256Signing", "benchmark", async (test) => {
    await new SigningBenchmark(test).run();
    test.succeed();
})
    .maxTicks(4000)
    .tag("benchmark");
