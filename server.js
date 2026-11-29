import db from "./db.js";
import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import dotenv from "dotenv";
import fileRoute from "./routes/Fileroute.js";
dotenv.config();

let app = express();

app.use(cors({
    methods: ["GET", "POST", "DELETE"],
    credentials: false
}));
app.use(express.json());
app.use(cookieParser());
app.use("/", fileRoute);

app.get("/", (req, res) => {
    console.log("Client IP:", req.ip);
    console.log("Socket IP:", req.socket.remoteAddress);
    console.log("Forwarded IP:", req.headers["x-forwarded-for"]);
    res.send("Hello World");
})

app.use((err, req, res, next) => {
    console.error("Unhandled route error:", err);

    if (res.headersSent) {
        return next(err);
    }

    res.status(err.status || err.statusCode || 500).json({
        status: false,
        message: "Something went wrong"
    });
});

app.listen(process.env.PORT, "0.0.0.0", () => {
    console.log("Server Started");
})
