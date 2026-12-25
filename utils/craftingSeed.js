const CraftingItem = require("../database/models/CraftingItem");

const DEFAULT_CRAFTING_ITEMS = [
    {
        itemId: "st84",
        name: "إس تي 84 سكلنسورد",
        category: "weapons",
        sortOrder: 1,
        materials: [
            { name: "حديد", qty: 60, added: 0 },
            { name: "ألمنيوم", qty: 60, added: 0 },
            { name: "بلاستيك", qty: 30, added: 0 },
            { name: "Gunpowder", qty: 15, added: 0 }
        ]
    },
    {
        itemId: "mx18",
        name: "أزرق كلاسي MX18",
        category: "weapons",
        sortOrder: 2,
        materials: [
            { name: "ماسورة سلاح", qty: 30, added: 0 },
            { name: "مقبض سلاح", qty: 56, added: 0 },
            { name: "قطع سلاح", qty: 61, added: 0 },
            { name: "جسم سلاح", qty: 30, added: 0 },
            { name: "نحاس", qty: 80, added: 0 },
            { name: "ألمنيوم", qty: 96, added: 0 },
            { name: "حديد", qty: 96, added: 0 },
            { name: "Gunpowder", qty: 24, added: 0 },
            { name: "Copper Wires", qty: 24, added: 0 }
        ]
    },
    {
        itemId: "gp3",
        name: "جي بي 3",
        category: "weapons",
        sortOrder: 3,
        materials: [
            { name: "ماسورة سلاح", qty: 30, added: 0 },
            { name: "مقبض سلاح", qty: 46, added: 0 },
            { name: "قطع سلاح", qty: 55, added: 0 },
            { name: "جسم سلاح", qty: 30, added: 0 },
            { name: "ألمنيوم", qty: 60, added: 0 },
            { name: "حديد", qty: 60, added: 0 },
            { name: "بلاستيك", qty: 30, added: 0 },
            { name: "Gunpowder", qty: 15, added: 0 }
        ]
    },
    {
        itemId: "gkn",
        name: "جي كي إن كلاسيك",
        category: "weapons",
        sortOrder: 4,
        materials: [
            { name: "ماسورة سلاح", qty: 35, added: 0 },
            { name: "مقبض سلاح", qty: 60, added: 0 },
            { name: "قطع سلاح", qty: 65, added: 0 },
            { name: "جسم سلاح", qty: 35, added: 0 },
            { name: "نحاس", qty: 120, added: 0 },
            { name: "ألمنيوم", qty: 144, added: 0 },
            { name: "حديد", qty: 144, added: 0 },
            { name: "مجموعة إلكترونية", qty: 12, added: 0 },
            { name: "Copper Wires", qty: 36, added: 0 },
            { name: "Gunpowder", qty: 36, added: 0 }
        ]
    },
    {
        itemId: "dan22",
        name: "دن 22 فيوجن",
        category: "weapons",
        sortOrder: 5,
        materials: [
            { name: "ماسورة سلاح", qty: 40, added: 0 },
            { name: "مقبض سلاح", qty: 64, added: 0 },
            { name: "قطع سلاح", qty: 70, added: 0 },
            { name: "جسم سلاح", qty: 40, added: 0 },
            { name: "نحاس", qty: 120, added: 0 },
            { name: "ألمنيوم", qty: 144, added: 0 },
            { name: "حديد", qty: 144, added: 0 },
            { name: "مجموعة إلكترونية", qty: 12, added: 0 },
            { name: "Copper Wires", qty: 36, added: 0 },
            { name: "Gunpowder", qty: 36, added: 0 }
        ]
    },
    {
        itemId: "sns",
        name: "مسدس SNS",
        category: "weapons",
        sortOrder: 6,
        materials: [
            { name: "بلاستيك", qty: 18, added: 0 },
            { name: "حديد", qty: 36, added: 0 },
            { name: "ألمنيوم", qty: 36, added: 0 }
        ]
    },
    {
        itemId: "mp14",
        name: "كلاسيك MP14",
        category: "weapons",
        sortOrder: 7,
        materials: [
            { name: "حديد", qty: 65, added: 0 },
            { name: "ألمنيوم", qty: 65, added: 0 },
            { name: "بلاستيك", qty: 18, added: 0 },
            { name: "Gunpowder", qty: 9, added: 0 }
        ]
    },
    {
        itemId: "ammo9",
        name: "ذخيرة مسدس",
        category: "weapons",
        sortOrder: 8,
        materials: [{ name: "نحاس", qty: 10, added: 0 }]
    },
    {
        itemId: "atm_bomb",
        name: "قنبلة صراف آلي",
        category: "weapons",
        sortOrder: 9,
        materials: [
            { name: "حديد", qty: 8, added: 0 },
            { name: "Copper Wires", qty: 3, added: 0 }
        ]
    },
    {
        itemId: "bat",
        name: "مضرب",
        category: "weapons",
        sortOrder: 10,
        materials: [{ name: "مطاط", qty: 10, added: 0 }]
    },
    {
        itemId: "box_lg",
        name: "صندوق تخزين كبير",
        category: "tools",
        sortOrder: 11,
        materials: [
            { name: "بلاستيك", qty: 60, added: 0 },
            { name: "حديد", qty: 120, added: 0 },
            { name: "ألمنيوم", qty: 120, added: 0 },
            { name: "لوح خشب", qty: 120, added: 0 },
            { name: "مطاط", qty: 120, added: 0 }
        ]
    },
    {
        itemId: "box_md",
        name: "صندوق تخزين متوسط",
        category: "tools",
        sortOrder: 12,
        materials: [
            { name: "مطاط", qty: 60, added: 0 },
            { name: "بلاستيك", qty: 30, added: 0 },
            { name: "حديد", qty: 60, added: 0 },
            { name: "لوح خشب", qty: 60, added: 0 }
        ]
    },
    {
        itemId: "box_sm",
        name: "صندوق تخزين صغير",
        category: "tools",
        sortOrder: 13,
        materials: [
            { name: "لوح خشب", qty: 24, added: 0 },
            { name: "بلاستيك", qty: 12, added: 0 },
            { name: "حديد", qty: 24, added: 0 }
        ]
    },
    {
        itemId: "medkit",
        name: "حقيبة إسعاف فردية",
        category: "medical",
        sortOrder: 14,
        materials: [
            { name: "Alcohol", qty: 6, added: 0 },
            { name: "Fabric", qty: 24, added: 0 },
            { name: "بلاستيك", qty: 12, added: 0 }
        ]
    },
    {
        itemId: "bandage",
        name: "ضمادة",
        category: "medical",
        sortOrder: 15,
        materials: [
            { name: "Alcohol", qty: 1, added: 0 },
            { name: "Fabric", qty: 3, added: 0 }
        ]
    }
];

async function ensureCraftingSeeded() {
    const count = await CraftingItem.countDocuments();
    if (count > 0) return;
    await CraftingItem.insertMany(DEFAULT_CRAFTING_ITEMS);
}

module.exports = {
    DEFAULT_CRAFTING_ITEMS,
    ensureCraftingSeeded
};
