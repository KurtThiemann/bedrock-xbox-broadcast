import { variables } from "@minecraft/server-admin";
import type { VariableSource } from "./VariableSource.ts";

/**
 * Reads BDS server variables: from `config/<script module uuid>/variables.json` if that folder exists, otherwise
 * from `config/default/variables.json`. The two are not merged.
 */
export class ServerVariableSource implements VariableSource {
    get(name: string): unknown {
        return variables.get(name);
    }

    /** Whether `name` is configured at all. */
    has(name: string): boolean {
        return variables.names.includes(name);
    }
}
