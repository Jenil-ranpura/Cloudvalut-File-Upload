import jwt from "jsonwebtoken";
import mongoose from "mongoose";

const tokenFromRequest = (req) => {
    const header = req.headers.authorization || "";

    if (header.startsWith("Bearer ")) {
        return header.slice("Bearer ".length).trim();
    }

    return req.cookies?.token;
};

const authMiddleware = (req, res, next) => {
    try {
        const token = tokenFromRequest(req);

        if (!token) {
            return res.status(401).json({
                status: false,
                message: "Authentication required"
            });
        }

        const decoded = jwt.verify(token, process.env.JWT_SECRET);

        if (!mongoose.isValidObjectId(decoded.id)) {
            return res.status(401).json({
                message: "Invalid user ID"
            });
        }

        req.user = decoded;
        next();
    } catch {
        return res.status(401).json({
            status: false,
            message: "Invalid or expired token"
        });
    }
};

export default authMiddleware;
