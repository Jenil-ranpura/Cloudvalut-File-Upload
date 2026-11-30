import db from "./db.js";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import fileRoute from "./routes/Fileroute.js";
import requestLogger from "./utils/requestLogger.js";
import { clientIp, logger } from "./utils/logger.js";
dotenv.config();

let app = express();

app.set("trust proxy", process.env.TRUST_PROXY === "true" ? 1 : false);

app.use(cors({
    methods: ["GET", "POST", "DELETE"],
    credentials: false
}));
app.use(express.json());
app.use(cookieParser());
app.use(requestLogger);
app.use("/", fileRoute);

app.get("/", (req, res) => {
    req.log.debug("Health check requested", {
        ip: clientIp(req),
        socketIp: req.socket.remoteAddress,
        forwardedFor: req.headers["x-forwarded-for"]
    });

    res.send("Hello World");
})

app.use((err, req, res, next) => {
    (req.log ?? logger).error("Unhandled route error", { err });

    if (res.headersSent) {
        return next(err);
    }

    res.status(err.status || err.statusCode || 500).json({
        status: false,
        message: "Something went wrong"
    });
});

const port = process.env.PORT;

const server = app.listen(port, "0.0.0.0", () => {
    logger.info("Server started", {
        port,
        environment: process.env.NODE_ENV || "development",
        logLevel: process.env.LOG_LEVEL || "info"
    });
});

server.on("error", (err) => {
    logger.error("Server failed to start", { err, port });

    process.exitCode = 1;
});

const shutdown = (signal) => {
    logger.info("Shutting down server", { signal });

    const forceExit = setTimeout(() => {
        logger.warn("Forcing shutdown after timeout", { signal });

        server.closeAllConnections?.();
        process.exit(0);
    }, 10000);

    forceExit.unref();

    server.close(() => {
        clearTimeout(forceExit);
        logger.info("Server closed. Exiting");

        process.exit(0);
    });

    server.closeIdleConnections?.();
};

process.on("SIGINT", () => shutdown("SIGINT"));
process.on("SIGTERM", () => shutdown("SIGTERM"));

process.on("unhandledRejection", (reason) => {
    logger.error("Unhandled promise rejection", {
        err: reason instanceof Error ? reason : new Error(String(reason))
    });
});

process.on("uncaughtException", (err) => {
    logger.error("Uncaught exception", { err });
});