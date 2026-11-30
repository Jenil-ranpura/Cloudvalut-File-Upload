import jwt from "jsonwebtoken";
import mongoose from "mongoose";

const tokenFromRequest = (req) => {
    const header = req.headers.authorization || "";

    if (header.startsWith("Bearer ")) {
        return header.slice("Bearer ".length).trim();
    }

    return req.cookies?.token;
};

const headerSource = (req) =>
    (req.headers.authorization || "").startsWith("Bearer ")
        ? "bearer-header"
        : "cookie";

const authMiddleware = (req, res, next) => {
    try {
        const token = tokenFromRequest(req);

        if (!token) {
            req.log?.warn("Authentication rejected: no token supplied", {
                source: headerSource(req)
            });

            return res.status(401).json({
                status: false,
                message: "Authentication required"
            });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        if (!mongoose.isValidObjectId(decoded.id)) {
            req.log?.warn("Authentication rejected: token has an invalid user id");

            return res.status(401).json({
                message: "Invalid user ID"
            });
        }

        req.user = decoded;

        req.log?.debug("Authentication succeeded", {
            userId: String(decoded.id),
            source: headerSource(req)
        });

        next();
    } catch (err) {
        req.log?.warn("Authentication rejected: invalid or expired token", {
            reason: err.message,
            source: headerSource(req)
        });

        return res.status(401).json({
            status: false,
            message: "Invalid or expired token"
        });
    }
};

export default authMiddleware;
