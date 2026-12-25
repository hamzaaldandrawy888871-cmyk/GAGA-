const mongoose = require("mongoose");

const laundryRequestSchema = new mongoose.Schema(
    {
        userId: { type: String, required: true },
        username: { type: String, required: true },
        dirtyAmount: { type: Number, required: true },
        tierId: { type: String, required: true },
        tierLabel: { type: String, required: true },
        pct: { type: Number, required: true },
        cleanAmount: { type: Number, required: true },
        unitAmount: { type: Number, default: 7500 },
        washCount: { type: Number, default: 1 },
        materials: {
            type: [
                {
                    name: String,
                    qty: Number
                }
            ],
            default: []
        },
        materialsSummary: { type: String, default: "" },
        status: {
            type: String,
            enum: ["pending", "approved", "rejected"],
            default: "pending"
        },
        reviewedBy: { type: String, default: null },
        reviewedByUsername: { type: String, default: null },
        reviewedAt: { type: Date, default: null },
        rejectionReason: { type: String, default: "" }
    },
    { timestamps: true }
);

module.exports = mongoose.model("LaundryRequest", laundryRequestSchema);
