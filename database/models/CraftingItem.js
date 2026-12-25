const mongoose = require("mongoose");

const craftingMaterialSchema = new mongoose.Schema(
    {
        name: { type: String, required: true },
        qty: { type: Number, required: true, min: 1 },
        added: { type: Number, default: 0, min: 0 }
    },
    { _id: false }
);

const craftingItemSchema = new mongoose.Schema(
    {
        itemId: { type: String, required: true, unique: true },
        name: { type: String, required: true },
        category: {
            type: String,
            enum: ["weapons", "tools", "medical"],
            default: "weapons"
        },
        imageUrl: { type: String, default: "" },
        note: { type: String, default: "" },
        materials: { type: [craftingMaterialSchema], default: [] },
        sortOrder: { type: Number, default: 0 }
    },
    { timestamps: true }
);

module.exports = mongoose.model("CraftingItem", craftingItemSchema);
