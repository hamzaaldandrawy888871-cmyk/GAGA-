const mongoose = require("mongoose");

const rulesAcceptanceSchema = new mongoose.Schema(
    {
        userId: {
            type: String,
            required: true,
            unique: true
        },

        username: {
            type: String,
            required: true
        },

        acceptedAt: {
            type: Date,
            default: Date.now
        }
    },
    {
        timestamps: true
    }
);

module.exports = mongoose.model(
    "RulesAcceptance",
    rulesAcceptanceSchema
);
