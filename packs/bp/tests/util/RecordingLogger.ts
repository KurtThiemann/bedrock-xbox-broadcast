import { Logger } from "../../scripts/util/Logger.ts";

/** Keeps log lines instead of printing them: `info: …`, `warn: …`, `error: …`. */
export class RecordingLogger extends Logger {
    readonly lines: string[] = [];

    override info(message: string): void {
        this.lines.push(`info: ${message}`);
    }

    override warn(message: string, error?: unknown): void {
        this.lines.push(`warn: ${message}${RecordingLogger.suffix(error)}`);
    }

    override error(message: string, error?: unknown): void {
        this.lines.push(`error: ${message}${RecordingLogger.suffix(error)}`);
    }

    /** Lines that start with `level`, then empties the log. */
    take(level?: "info" | "warn" | "error"): string[] {
        const lines = this.lines.filter((line) => level === undefined || line.startsWith(`${level}: `));
        this.lines.length = 0;
        return lines;
    }

    private static suffix(error: unknown): string {
        return error === undefined ? "" : `: ${error instanceof Error ? error.message : String(error)}`;
    }
}
