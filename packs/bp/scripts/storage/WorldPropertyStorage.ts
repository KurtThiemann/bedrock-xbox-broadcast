import { world } from "@minecraft/server";
import type { PropertyStorage } from "./PropertyStorage.ts";

/** World dynamic properties. They are saved with the world, and only readable once it has loaded. */
export class WorldPropertyStorage implements PropertyStorage {
    /** The engine's limit for a dynamic property string. */
    readonly maxValueLength = 32767;

    get(name: string): string | undefined {
        const value = world.getDynamicProperty(name);
        return typeof value === "string" ? value : undefined;
    }

    set(name: string, value: string | undefined): void {
        world.setDynamicProperty(name, value);
    }
}
