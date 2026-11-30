const LEVELS = {
    error: 0,
    warn: 1,
    info: 2,
    debug: 3
};

const DEFAULT_LEVEL = "info";

const resolveThreshold = () => {
    const configured = String(process.env.LOG_LEVEL || DEFAULT_LEVEL).toLowerCase();

    return LEVELS[configured] ?? LEVELS[DEFAULT_LEVEL];
};

const threshold = resolveThreshold();

const formatValue = (key, value) => {
    if (value === null) {
        return `${key}=null`;
    }

    if (value instanceof Error) {
        return `${key}="${value.message}"`;
    }

    if (typeof value === "object") {
        try {
            return `${key}=${JSON.stringify(value)}`;
        } catch {
            return `${key}="[unserializable]"`;
        }
    }

    return `${key}=${String(value)}`;
};

const formatMeta = (meta) => {
    if (!meta || typeof meta !== "object") {
        return "";
    }

    const parts = Object.entries(meta)
        .filter(([, value]) => value !== undefined)
        .map(([key, value]) => formatValue(key, value));

    if (parts.length === 0) {
        return "";
    }

    return ` ${parts.join(" ")}`;
};

const write = (level, message, meta) => {
    if (LEVELS[level] > threshold) {
        return;
    }

    const line = `[${new Date().toISOString()}] ${level.toUpperCase().padEnd(5)} ${message}${formatMeta(meta)}`;

    if (level === "error") {
        console.error(line);
    } else if (level === "warn") {
        console.warn(line);
    } else {
        console.log(line);
    }

    if (!meta || typeof meta !== "object") {
        return;
    }

    // Print stack traces on their own lines so they stay readable.
    for (const [key, value] of Object.entries(meta)) {
        if (value instanceof Error && value.stack && level === "error") {
            console.error(`${key} stack:\n${value.stack}`);
        }
    }
};

export const logger = {
    error: (message, meta) => write("error", message, meta),
    warn: (message, meta) => write("warn", message, meta),
    info: (message, meta) => write("info", message, meta),
    debug: (message, meta) => write("debug", message, meta)
};

/**
 * Request bound logger. Request/user context is read lazily so logs written
 * after auth middleware still carry the authenticated user id.
 */
export const createRequestLogger = (req, requestId) => {
    const context = () => ({
        requestId,
        method: req.method,
        path: req.originalUrl,
        ip: req.ip,
        userId: req.user?.id ? String(req.user.id) : undefined
    });

    const emit = (level, message, meta) =>
        write(level, message, { ...context(), ...meta });

    return {
        requestId,
        error: (message, meta) => emit("error", message, meta),
        warn: (message, meta) => emit("warn", message, meta),
        info: (message, meta) => emit("info", message, meta),
        debug: (message, meta) => emit("debug", message, meta)
    };
};

export default logger;
