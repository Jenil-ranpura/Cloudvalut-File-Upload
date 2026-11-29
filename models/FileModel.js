import mongoose from "mongoose";

let FileSchema = mongoose.Schema({
    originalname: {
        type: String,
        required: true
    },

    storagekey: {
        type: String,
        required: true,
        unique: true
    },

    size: {
        type: Number,
        required: true
    },

    mimetype: {
        type: String,
        required: true
    },

    ownerId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: "User",
        required: true
    }
}, {timestamps: true});

FileSchema.index({ ownerId: 1, createdAt: -1 });

let FileModel = mongoose.model("File", FileSchema);

export default FileModel;
