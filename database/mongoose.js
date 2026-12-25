const mongoose = require("mongoose");
const dns = require("dns");

dns.setServers(["1.1.1.1", "8.8.8.8"]);

async function connectDatabase() {
    try {
        await mongoose.connect(process.env.MONGO_URI);

        console.log("✅ MongoDB Connected");
    } catch (error) {
        console.error("❌ MongoDB Error:");
        console.error(error);

        // أغلب أخطاء الاتصال بـ Atlas هي من قائمة الـ IP المسموحة:
        // على موقع MongoDB Atlas → Security (Network Access) →
        // اضف IP الخادم الحالي أو 0.0.0.0/0 لو الهوست بيغيّر الـ IP
        if (
            error instanceof
                mongoose.mongo.MongoServerSelectionError ||
            /MongoServerSelectionError|Could not connect|whitelist/i.test(
                error.message || ""
            )
        ) {
            console.log(
                "\n⚠️ سبب محتمل: MongoDB Atlas رافض الـ IP بتاع الخادم الحالي."
            );
            console.log(
                "   في MongoDB Atlas: القائمة اليمين → Security → Network Access →"
            );
            console.log(
                "   Add IP Address → اضف 0.0.0.0/0 (لأن IP الهوست ممكن يتغير كل مرة) → Confirm."
            );
        }

        throw error;
    }
}

module.exports = connectDatabase;
