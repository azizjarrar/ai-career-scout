// Structured console logger with timestamps and safe metadata serialization.
type LogLevel = "INFO" | "WARN" | "ERROR";

function emit(level: LogLevel, scope: string, message: string, meta?: Record<string, unknown>): void {
  const timestamp = new Date().toISOString();
  const suffix = meta ? ` ${JSON.stringify(meta)}` : "";
  const line = `[${timestamp}] [${level}] [${scope}] ${message}${suffix}`;
  if (level === "ERROR") {
    console.error(line);
  } else if (level === "WARN") {
    console.warn(line);
  } else {
    console.log(line);
  }
}

export function createLogger(scope: string) {
  return {
    info: (message: string, meta?: Record<string, unknown>) => emit("INFO", scope, message, meta),
    warn: (message: string, meta?: Record<string, unknown>) => emit("WARN", scope, message, meta),
    error: (message: string, meta?: Record<string, unknown>) => emit("ERROR", scope, message, meta),
  };
}
