const mongoose = require("mongoose");

const warningLogSchema = new mongoose.Schema(
    {
        userId: {
            type: String,
            required: true
        },
        username: {
            type: String,
            required: true
        },
        type: {
            type: String,
            enum: ["alert", "warn", "unwarn", "manual_sync"],
            required: true
        },
        warnLevel: {
            type: Number,
            default: 0
        },
        reason: {
            type: String,
            required: true
        },
        sentBy: {
            type: String,
            required: true
        },
        sentByUsername: {
            type: String,
            default: ""
        },
        guildId: {
            type: String,
            default: null
        }
    },
    {
        timestamps: true
    }
);

warningLogSchema.index({ userId: 1, createdAt: -1 });
warningLogSchema.index({ createdAt: -1 });

module.exports = mongoose.model("WarningLog", warningLogSchema);
