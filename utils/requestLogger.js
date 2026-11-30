import crypto from "crypto";

import { createRequestLogger } from "./logger.js";

const SLOW_REQUEST_MS = 5000;

const requestIdFromHeader = (req) => {
    const incoming = req.headers["x-request-id"];

    if (typeof incoming !== "string") {
        return crypto.randomUUID();
    }

    const trimmed = incoming.trim();

    if (!trimmed || trimmed.length > 64) {
        return crypto.randomUUID();
    }

    return trimmed;
};

const requestLogger = (req, res, next) => {
    const requestId = requestIdFromHeader(req);

    req.requestId = requestId;
    req.log = createRequestLogger(req, requestId);

    res.setHeader("X-Request-Id", requestId);

    const startedAt = process.hrtime.bigint();

    req.log.debug("Request received", {
        contentLength: req.headers["content-length"],
        userAgent: req.headers["user-agent"]
    });

    let finished = false;

    const finish = (event) => {
        if (finished) {
            return;
        }

        finished = true;

        const durationMs = Math.round(Number(process.hrtime.bigint() - startedAt) / 1e6);

        const meta = {
            statusCode: res.statusCode,
            durationMs,
            event
        };

        if (event === "aborted") {
            req.log.warn("Request aborted by client", meta);
            return;
        }

        if (res.statusCode >= 500) {
            req.log.error("Request failed", meta);
            return;
        }

        if (res.statusCode >= 400) {
            req.log.warn("Request completed with client error", meta);
            return;
        }

        if (durationMs >= SLOW_REQUEST_MS) {
            req.log.warn("Slow request completed", meta);
            return;
        }

        req.log.info("Request completed", meta);
    };

    res.on("finish", () => finish("finish"));
    res.on("close", () => {
        if (!res.writableFinished) {
            finish("aborted");
        }
    });

    next();
};

export default requestLogger;
