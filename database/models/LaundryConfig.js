const mongoose = require("mongoose");

const laundryMaterialSchema = new mongoose.Schema(
    {
        name: { type: String, required: true },
        qty: { type: Number, required: true, min: 1 },
        mode: { type: String, enum: ["per_washes", "per_order", "per_unit", "per_wash"], default: "per_washes" },
        everyWashes: { type: Number, default: 1, min: 1 },
        perAmount: { type: Number, default: 7500, min: 1 }
    },
    { _id: false }
);

const laundryTierSchema = new mongoose.Schema(
    {
        tierId: { type: String, required: true },
        label: { type: String, required: true },
        redPerUnit: { type: Number, default: 7500, min: 1 },
        greenPerUnit: { type: Number, default: 6500, min: 1 },
        pct: { type: Number, default: 87, min: 1, max: 100 },
        unitAmount: { type: Number, default: 7500, min: 1 },
        minAmount: { type: Number, default: 100, min: 0 },
        maxAmount: { type: Number, default: 0, min: 0 },
        buttonStyle: { type: String, enum: ["primary", "secondary", "success", "danger"], default: "primary" },
        materials: { type: [laundryMaterialSchema], default: [] }
    },
    { _id: false }
);

const laundryConfigSchema = new mongoose.Schema(
    {
        key: { type: String, required: true, unique: true, default: "main" },
        isOpen: { type: Boolean, default: true },
        statusNote: { type: String, default: "متاح لاستلام طلبات الغسيل الآن" },
        tiers: { type: [laundryTierSchema], default: [] }
    },
    { timestamps: true }
);

module.exports = mongoose.model("LaundryConfig", laundryConfigSchema);
