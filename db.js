import mongoose from "mongoose";
import dotenv from "dotenv";
dotenv.config();

import { logger } from "./utils/logger.js";

logger.info("Connecting to MongoDB");

mongoose.connect(process.env.MONGO_URI).catch((err) => {
    logger.error("Initial MongoDB connection failed", { err });
});

let db = mongoose.connection;

db.on("connected", () => {
    logger.info("Database connected successfully", {
        host: db.host,
        database: db.name
    });
})

db.on("error", (err) => {
    logger.error("Database connection error", { err });
})

db.on("disconnect", () => {
    logger.warn("Database disconnected");
})

db.on("reconnected", () => {
    logger.info("Database reconnected");
})

export default db;
