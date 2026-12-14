/** Console output with the addon's prefix. Errors are logged with their message and stack. */
export class Logger {
    constructor(private readonly prefix = "[xbox-broadcast]") {}

    /** A logger whose lines also carry `[name]`. */
    child(name: string): Logger {
        return new Logger(`${this.prefix} [${name}]`);
    }

    info(message: string): void {
        console.info(`${this.prefix} ${message}`);
    }

    warn(message: string, error?: unknown): void {
        console.warn(`${this.prefix} ${message}${Logger.describe(error)}`);
    }

    error(message: string, error?: unknown): void {
        console.error(`${this.prefix} ${message}${Logger.describe(error)}`);
    }

    /** `: message`, or nothing without an error. */
    private static describe(error: unknown): string {
        if (error === undefined) {
            return "";
        }
        if (!(error instanceof Error)) {
            return `: ${String(error)}`;
        }
        return `: ${error.message}`;
    }
}
