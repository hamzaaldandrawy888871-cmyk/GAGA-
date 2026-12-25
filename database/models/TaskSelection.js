const mongoose = require("mongoose");

const taskSelectionSchema = new mongoose.Schema(
    {
        key: {
            type: String,
            required: true,
            unique: true,
            default: "active_selection"
        },
        userIds: {
            type: [String],
            default: []
        },
        lastUpdatedBy: {
            type: String,
            default: null
        },
        lastUpdatedAt: {
            type: Date,
            default: null
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model("TaskSelection", taskSelectionSchema);
