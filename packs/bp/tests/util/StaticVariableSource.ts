import type { VariableSource } from "../../scripts/config/VariableSource.ts";

/** Fixed variables, in place of the server's variables.json. */
export class StaticVariableSource implements VariableSource {
    constructor(private readonly values: Record<string, unknown> = {}) {}

    get(name: string): unknown {
        return this.values[name];
    }
}
