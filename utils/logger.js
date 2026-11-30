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

const MAX_IP_LENGTH = 128;

const normalizeIp = (value) => {
    if (typeof value !== "string") {
        return undefined;
    }

    let ip = value.trim();

    if (!ip || ip.length > MAX_IP_LENGTH) {
        return undefined;
    }

    if (ip.startsWith("[")) {
        // "[2001:db8::1]:443" -> "2001:db8::1"
        const end = ip.indexOf("]");

        if (end !== -1) {
            ip = ip.slice(1, end);
        }
    } else if (ip.split(":").length === 2) {
        // "203.0.113.7:51234" -> "203.0.113.7"
        const [host, port] = ip.split(":");

        if (/^\d+$/.test(port)) {
            ip = host;
        }
    }

    if (ip.startsWith("::ffff:")) {
        ip = ip.slice(7);
    }

    return ip || undefined;
};

/**
 * Best known client address. The forwarding headers come first so that logs
 * show the real caller when the API sits behind a proxy or tunnel (Tailscale
 * Funnel, Cloudflare, nginx). Falls back to the socket address.
 */
export const clientIp = (req) => {
    const forwarded = req?.headers?.["x-forwarded-for"];
    const chain = Array.isArray(forwarded) ? forwarded.join(",") : forwarded;

    if (typeof chain === "string") {
        for (const entry of chain.split(",")) {
            const ip = normalizeIp(entry);

            if (ip) {
                return ip;
            }
        }
    }

    return (
        normalizeIp(req?.headers?.["x-real-ip"]) ??
        normalizeIp(req?.ip) ??
        normalizeIp(req?.socket?.remoteAddress) ??
        "unknown"
    );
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
        ip: clientIp(req),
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
