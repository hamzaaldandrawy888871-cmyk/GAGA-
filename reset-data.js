require("dotenv").config();

const mongoose = require("mongoose");
const dns = require("dns");

dns.setServers(["1.1.1.1", "8.8.8.8"]);

const LeaveSession = require("./database/models/LeaveSession");
const TaskMember = require("./database/models/TaskMember");
const WarningLog = require("./database/models/WarningLog");
const FormState = require("./database/models/FormState");
const AuditLog = require("./database/models/AuditLog");
const MessageLog = require("./database/models/MessageLog");
const RulesAcceptance = require("./database/models/RulesAcceptance");
const LockedVoiceChannel = require("./database/models/LockedVoiceChannel");

const MODELS = [
    ["LeaveSession (الإجازات)", LeaveSession],
    ["TaskMember (أعضاء التاسكات والورنات)", TaskMember],
    ["WarningLog (سجل التحذيرات والورنات)", WarningLog],
    ["FormState (حالة الفورمات المثبتة)", FormState],
    ["AuditLog (سجل العمليات)", AuditLog],
    ["MessageLog (سجل الرسائل)", MessageLog],
    ["RulesAcceptance (موافقات القوانين)", RulesAcceptance],
    ["LockedVoiceChannel (الفويسات المقفولة بالبوت)", LockedVoiceChannel]
];

(async () => {
    const shouldRun = process.argv.includes("--yes") || process.argv.includes("-y");

    if (!shouldRun) {
        console.log("");
        console.log("⚠️  هذا السكريبت يمسح كل بيانات البوت نهائيًا (البيانات التجريبية).");
        console.log("⚠️  لو متأكد عايز تكمّل، شغّله بالعبارة دي:");
        console.log("    node reset-data.js --yes");
        console.log("");
        return;
    }

    try {
        await mongoose.connect(process.env.MONGO_URI);

        console.log("✅ MongoDB Connected - جاري مسح البيانات...");

        for (const [name, model] of MODELS) {
            const ret = await model.deleteMany({});
            console.log(`   🗑️ مسحت ${ret.deletedCount} سجل من: ${name}`);
        }

        console.log("✅ تم مسح كل البيانات بنجاح!");
    } catch (error) {
        console.error("❌ MongoDB Error:");
        console.error(error);
    } finally {
        await mongoose.disconnect();
        console.log("🔌 تم فصل الاتصال بقاعدة البيانات");
    }
})();
