const mongoose = require("mongoose");

const formStateSchema = new mongoose.Schema(
    {
        key: {
            type: String,
            required: true,
            unique: true
        },
        channelId: {
            type: String,
            required: true
        },
        messageId: {
            type: String,
            required: true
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

module.exports = mongoose.model("FormState", formStateSchema);
