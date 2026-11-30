import express from "express";
import multer from "multer";
import crypto from "crypto";
import path from "path";

import {
    FileUpload,
    FileDelete,
    FileDownload,
    getFiles,
    getStorageUsage
} from "../controllers/Fileuploadcontroller.js";

import authMiddleware from "../utils/jwt.js";
import createDictionary from "../utils/storage.js";
import UserModel from "../models/UserModel.js";

import {
    downloadLimiter,
    uploadLimiter,
    listLimiter,
    deleteLimiter
} from "../utils/rateLimit.js";

import {
    downloadConcurrency,
    uploadConcurrency
} from "../utils/concurrency.js";

const fileRoute = express.Router();

const storage = multer.diskStorage({
    destination: async (req, file, cb) => {
        try {
            const userDictionary = await createDictionary(req.user.id);
            cb(null, userDictionary);
        } catch (err) {
            cb(err);
        }
    },

    filename: (req, file, cb) => {
        const uniqueId = crypto.randomUUID();
        const extension = path.extname(file.originalname);
        cb(null, uniqueId + extension);
    }
});

const releaseReservation = async (userId, amount) => {
    const user = await UserModel.findOneAndUpdate(
        {
            _id: userId,
            preservedStorage: { $gte: amount }
        },
        {
            $inc: { preservedStorage: -amount }
        },
        {
            new: true
        }
    );

    if (!user) {
        throw new Error("Failed to release upload reservation");
    }

    return user;
};

const quotaUpload = async (req, res, next) => {
    const declared = Number(req.headers["x-upload-size"]);

    if (!Number.isSafeInteger(declared) || declared <= 0) {
        req.log?.warn("Upload rejected: invalid declared size", {
            declaredSize: req.headers["x-upload-size"]
        });

        return res.status(400).json({
            status: false,
            message: "Invalid upload size"
        });
    }

    try {
        const user = await UserModel.findOneAndUpdate(
            {
                _id: req.user.id,
                $expr: {
                    $lte: [
                        {
                            $add: [
                                { $ifNull: ["$usedStorage", 0] },
                                { $ifNull: ["$preservedStorage", 0] },
                                declared
                            ]
                        },
                        { $ifNull: ["$storage", 0] }
                    ]
                }
            },
            {
                $inc: { preservedStorage: declared }
            },
            {
                new: true
            }
        );

        if (!user) {
            const userExists = await UserModel.exists({ _id: req.user.id });

            if (!userExists) {
                req.log?.warn("Upload rejected: user no longer exists");

                return res.status(404).json({
                    status: false,
                    message: "User not found"
                });
            }

            req.log?.warn("Upload rejected: insufficient storage", {
                declaredSize: declared
            });

            return res.status(413).json({
                status: false,
                message: "Insufficient storage available"
            });
        }

        req.log?.debug("Upload storage reserved", {
            declaredSize: declared,
            preservedStorage: user.preservedStorage
        });

        let reservationState = "reserved";
        req.uploadReservationSize = declared;

        req.releaseUploadReservation = async () => {
            if (reservationState !== "reserved") {
                return;
            }

            reservationState = "releasing";

            try {
                await releaseReservation(req.user.id, declared);
                reservationState = "released";

                req.log?.debug("Upload storage reservation released", {
                    declaredSize: declared
                });
            } catch (err) {
                reservationState = "unknown";

                req.log?.error("Failed to release upload reservation", {
                    err,
                    declaredSize: declared
                });

                throw err;
            }
        };

        req.commitUploadReservation = async (actualSize) => {
            if (reservationState !== "reserved") {
                throw new Error("Upload reservation is not active");
            }

            if (
                !Number.isSafeInteger(actualSize) ||
                actualSize <= 0 ||
                actualSize > declared
            ) {
                throw new Error("Invalid actual upload size");
            }

            reservationState = "committing";

            let updatedUser;

            try {
                updatedUser = await UserModel.findOneAndUpdate(
                    {
                        _id: req.user.id,
                        preservedStorage: { $gte: declared }
                    },
                    {
                        $inc: {
                            preservedStorage: -declared,
                            usedStorage: actualSize
                        }
                    },
                    {
                        new: true
                    }
                );
            } catch (err) {
                reservationState = "unknown";

                req.log?.error("Failed to commit upload reservation", {
                    err,
                    declaredSize: declared,
                    actualSize
                });

                throw err;
            }

            if (!updatedUser) {
                reservationState = "reserved";

                req.log?.error("Upload reservation commit did not match any user", {
                    declaredSize: declared,
                    actualSize
                });

                throw new Error("Failed to commit upload reservation");
            }

            reservationState = "committed";

            req.log?.debug("Upload storage committed", {
                declaredSize: declared,
                actualSize,
                usedStorage: updatedUser.usedStorage
            });

            return updatedUser;
        };

        req.uploadAborted = false;
        req.on("aborted", () => {
            req.uploadAborted = true;
        });

        const upload = multer({
            storage,
            limits: {
                fileSize: declared,
                files: 1
            }
        });

        upload.single("myFile")(req, res, async (err) => {
            if (err || req.uploadAborted) {
                req.log?.warn("Upload failed while receiving the file", {
                    aborted: req.uploadAborted,
                    responseDestroyed: res.destroyed,
                    reason: err?.message
                });

                try {
                    await req.releaseUploadReservation();
                } catch (releaseErr) {
                    req.log?.error("Reservation release failed", {
                        err: releaseErr
                    });
                }

                if (req.uploadAborted || res.destroyed) {
                    return;
                }

                if (
                    err instanceof multer.MulterError &&
                    err.code === "LIMIT_FILE_SIZE"
                ) {
                    req.log?.warn("Upload rejected: file exceeds reserved size", {
                        declaredSize: declared
                    });

                    return res.status(413).json({
                        status: false,
                        message: "File exceeds reserved upload size"
                    });
                }

                req.log?.error("Multer rejected the upload", { err });

                return res.status(400).json({
                    status: false,
                    message: "Invalid file upload"
                });
            }

            next();
        });
    } catch (err) {
        req.log?.error("Quota middleware error", { err });

        try {
            await req.releaseUploadReservation?.();
        } catch (releaseErr) {
            req.log?.error("Reservation release failed", { err: releaseErr });
        }

        next(err);
    }
};

fileRoute.post(
    "/file-upload",
    authMiddleware,
    uploadLimiter,
    uploadConcurrency,
    quotaUpload,
    FileUpload
);

fileRoute.get(
    "/file-download/:id",
    authMiddleware,
    downloadLimiter,
    downloadConcurrency,
    FileDownload
);

fileRoute.delete(
    "/file-delete/:id",
    authMiddleware,
    deleteLimiter,
    FileDelete
);

fileRoute.get(
    "/files",
    authMiddleware,
    listLimiter,
    getFiles
);

fileRoute.get(
    "/storage-usage",
    authMiddleware,
    getStorageUsage
);

export default fileRoute;
