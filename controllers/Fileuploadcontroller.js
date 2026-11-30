import fs from "fs/promises";
import path from "path";

import createDictionary from "../utils/storage.js";
import FileModel from "../models/FileModel.js";
import UserModel from "../models/UserModel.js";

const MAX_PAGE = 10000;

const FileUpload = async (req, res) => {
    let newFile = null;

    try {
        if (!req.file) {
            req.log.warn("Upload rejected: no file in request");

            await req.releaseUploadReservation();

            return res.status(400).json({
                status: false,
                message: "No file uploaded"
            });
        }

        const fileSize = req.file.size;
        const declaredSize = req.uploadReservationSize;

        if (
            !Number.isSafeInteger(fileSize) ||
            fileSize <= 0 ||
            fileSize > declaredSize
        ) {
            throw new Error("Invalid uploaded file size");
        }

        newFile = await FileModel.create({
            originalname: req.file.originalname,
            storagekey: req.file.filename,
            size: fileSize,
            mimetype: req.file.mimetype,
            ownerId: req.user.id
        });

        await req.commitUploadReservation(fileSize);

        req.log.info("File uploaded", {
            fileId: String(newFile._id),
            fileName: newFile.originalname,
            size: newFile.size,
            mimetype: newFile.mimetype
        });

        return res.status(201).json({
            status: true,
            message: "File uploaded successfully",
            file: {
                id: newFile._id,
                originalname: newFile.originalname,
                size: newFile.size,
                mimetype: newFile.mimetype,
                createdAt: newFile.createdAt
            }
        });
    } catch (err) {
        req.log.error("File upload failed", {
            err,
            fileId: newFile ? String(newFile._id) : undefined,
            fileName: req.file?.originalname,
            size: req.file?.size
        });

        if (newFile) {
            try {
                await FileModel.deleteOne({ _id: newFile._id });

                req.log.debug("Removed file metadata after failed upload", {
                    fileId: String(newFile._id)
                });
            } catch (deleteErr) {
                req.log.error("Failed to delete file metadata", {
                    err: deleteErr,
                    fileId: String(newFile._id)
                });
            }
        }

        if (req.file?.path) {
            try {
                await fs.unlink(req.file.path);

                req.log.debug("Removed uploaded file from disk after failure", {
                    storedName: req.file.filename
                });
            } catch (unlinkErr) {
                if (unlinkErr.code !== "ENOENT") {
                    req.log.error("Failed to delete physical file", {
                        err: unlinkErr,
                        storedName: req.file.filename
                    });
                }
            }
        }

        try {
            await req.releaseUploadReservation();
        } catch (releaseErr) {
            req.log.error("Failed to release storage reservation", {
                err: releaseErr
            });
        }

        if (res.headersSent || res.destroyed) {
            return;
        }

        return res.status(err.statusCode || 500).json({
            status: false,
            message: err.statusCode ? err.message : "File upload failed"
        });
    }
};

const FileDelete = async (req, res) => {
    try {
        const file = await FileModel.findOneAndDelete({
            _id: req.params.id,
            ownerId: req.user.id
        });

        if (!file) {
            req.log.warn("Delete rejected: file not found for this user", {
                fileId: req.params.id
            });

            const error = new Error("File not found");
            error.statusCode = 404;

            throw error;
        }

        const quota = await UserModel.updateOne(
            {
                _id: req.user.id
            },
            [
                {
                    $set: {
                        usedStorage: {
                            $max: [
                                0,
                                {
                                    $subtract: [
                                        { $ifNull: ["$usedStorage", 0] },
                                        file.size
                                    ]
                                }
                            ]
                        }
                    }
                }
            ],
            {
                updatePipeline: true
            }
        );

        if (quota.matchedCount === 0) {
            req.log.error(
                "Storage not released: user no longer exists",
                {
                    fileId: String(file._id),
                    size: file.size
                }
            );
        }

        const userDictionary = await createDictionary(req.user.id);

        const filePath = path.join(
            userDictionary,
            path.basename(file.storagekey)
        );

        await fs.unlink(filePath).catch((err) => {
            if (err.code !== "ENOENT") {
                req.log.error("Failed to delete physical file", {
                    err,
                    fileId: String(file._id)
                });
            }
        });

        req.log.info("File deleted", {
            fileId: String(file._id),
            fileName: file.originalname,
            size: file.size
        });

        return res.status(200).json({
            status: true,
            message: "File deleted successfully"
        });
    } catch (err) {
        req.log.error("File deletion failed", {
            err,
            fileId: req.params.id
        });

        return res.status(err.statusCode || 500).json({
            status: false,
            message: err.statusCode ? err.message : "File deletion failed"
        });
    }
};

const FileDownload = async (req, res) => {
    try {
        const file = await FileModel.findOne({
            _id: req.params.id,
            ownerId: req.user.id
        }).lean();

        if (!file) {
            req.log.warn("Download rejected: file not found for this user", {
                fileId: req.params.id
            });

            const error = new Error("File not found");
            error.statusCode = 404;

            throw error;
        }

        const userDictionary = await createDictionary(req.user.id);

        const filePath = path.join(
            userDictionary,
            path.basename(file.storagekey)
        );

        try {
            await fs.access(filePath);
        } catch {
            req.log.error("File metadata exists but the stored file is missing", {
                fileId: String(file._id),
                storedName: path.basename(file.storagekey)
            });

            const error = new Error("File is missing from storage");
            error.statusCode = 404;

            throw error;
        }

        res.setHeader(
            "Content-Type",
            file.mimetype || "application/octet-stream"
        );

        res.setHeader("X-Content-Type-Options", "nosniff");

        return res.download(filePath, file.originalname, (err) => {
            if (!err) {
                req.log.info("File downloaded", {
                    fileId: String(file._id),
                    fileName: file.originalname,
                    size: file.size
                });

                return;
            }

            if (res.headersSent) {
                req.log.warn("Download interrupted after headers were sent", {
                    err,
                    fileId: String(file._id)
                });

                res.end();
                return;
            }

            req.log.error("File download failed", {
                err,
                fileId: String(file._id),
                fileName: file.originalname
            });

            res.status(500).json({
                status: false,
                message: "File download failed"
            });
        });
    } catch (err) {
        req.log.error("File download failed", {
            err,
            fileId: req.params.id
        });

        return res.status(err.statusCode || 500).json({
            status: false,
            message: err.statusCode ? err.message : "File download failed"
        });
    }
};

const getFiles = async (req, res) => {
    try {
        const userId = req.user.id;

        const page = Math.min(
            MAX_PAGE,
            Math.max(1, parseInt(req.query.page) || 1)
        );

        const limit = 30;
        const skip = (page - 1) * limit;

        const search = req.query.search?.trim();

        const filter = {
            ownerId: userId
        };

        if (search) {
            filter.originalname = {
                $regex: search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"),
                $options: "i"
            };
        }

        const [files, totalFiles] = await Promise.all([
            FileModel.find(filter)
                .select("originalname storagekey size mimetype createdAt")
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),

            FileModel.countDocuments(filter)
        ]);

        req.log.info("Files listed", {
            page,
            limit,
            returned: files.length,
            totalFiles,
            search: search || undefined
        });

        return res.status(200).json({
            status: true,
            message: "Files fetched successfully",
            pagination: {
                currentPage: page,
                totalPages: Math.ceil(totalFiles / limit),
                totalFiles,
                hasNextPage: page * limit < totalFiles,
                hasPreviousPage: page > 1
            },
            files
        });
    } catch (err) {
        req.log.error("Failed to list files", { err });

        return res.status(500).json({
            status: false,
            message: "Failed to fetch files"
        });
    }
};

const getStorageUsage = async (req, res) => {
    try {
        const user = await UserModel.findById(req.user.id)
            .select("username email storage usedStorage preservedStorage")
            .lean();

        if (!user) {
            req.log.warn("Storage usage requested for a missing user");

            return res.status(404).json({
                status: false,
                message: "User not found"
            });
        }

        const storage_quota = user.storage ?? 0;
        const storage_used = user.usedStorage ?? 0;
        const storage_reserved = user.preservedStorage ?? 0;

        const storage_remaining = Math.max(
            0,
            storage_quota - storage_used - storage_reserved
        );

        req.log.debug("Storage usage fetched", {
            storageQuota: storage_quota,
            storageUsed: storage_used,
            storageReserved: storage_reserved,
            storageRemaining: storage_remaining
        });

        return res.status(200).json({
            status: true,
            message: "Storage usage fetched successfully",
            user: {
                id: user._id,
                username: user.username,
                email: user.email,

                storage_quota,
                storage_used,
                storage_reserved,
                storage_remaining
            }
        });
    } catch (err) {
        req.log.error("Failed to fetch storage usage", { err });

        return res.status(500).json({
            status: false,
            message: "Failed to fetch storage usage"
        });
    }
};

export {
    FileUpload,
    FileDelete,
    FileDownload,
    getFiles,
    getStorageUsage
};
