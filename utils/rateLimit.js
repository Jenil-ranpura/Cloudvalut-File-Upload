import { rateLimit, ipKeyGenerator } from "express-rate-limit";

const keyByUser = (req) => req.user?.id ?? ipKeyGenerator(req.ip);

const tooManyRequests = (message) => (req, res) =>
    res.status(429).json({ status: false, message });

export const downloadLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 30,
    keyGenerator: keyByUser,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: tooManyRequests(
        "Too many downloads. Please wait a minute and try again."
    )
});

export const listLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 120,
    keyGenerator: keyByUser,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: tooManyRequests(
        "Too many requests. Please slow down and try again."
    )
});

export const deleteLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    keyGenerator: keyByUser,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: tooManyRequests(
        "Too many delete requests. Please slow down and try again."
    )
});

export const uploadLimiter = rateLimit({
    windowMs: 10 * 60 * 1000,
    limit: 20,
    keyGenerator: keyByUser,
    standardHeaders: "draft-7",
    legacyHeaders: false,
    handler: tooManyRequests(
        "Too many uploads. Please wait a few minutes and try again."
    )
});
