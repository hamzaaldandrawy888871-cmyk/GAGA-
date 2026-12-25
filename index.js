require("dotenv").config();

const {
    Client,
    GatewayIntentBits
} = require("discord.js");

const { Agent } = require("undici");

const commandHandler = require("./handlers/commandHandler");
const eventHandler = require("./handlers/eventHandler");
const connectDatabase = require("./database/mongoose");
const { startLeaveRoleScheduler } = require("./handlers/leaveRoleScheduler");
const { startWarnRoleScheduler } = require("./handlers/warnRoleScheduler");
const { ensureFormsPinned } = require("./utils/forms");
const { ensureCraftingFormExists } = require("./utils/craftingForm");
const { ensureLaundryFormExists } = require("./utils/laundryForm");
const { setLogClient, sendBotLog } = require("./utils/logChannel");
const { isNetworkError } = require("./utils/network");
const { WHITELISTED_USER_IDS, getBotConfig } = require("./utils/permissions");
const { cacheGuildInvites } = require("./utils/inviteTracker");

const whitelistMentions = WHITELISTED_USER_IDS.length
    ? WHITELISTED_USER_IDS.map((id) => `<@${id}>`).join(" ")
    : undefined;

const discordAgent = new Agent({
    connect: {
        timeout: 60000,
        keepAlive: true,
        keepAliveTimeout: 30000
    }
});

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMembers,
        GatewayIntentBits.GuildInvites
    ],
    rest: {
        timeout: 90000,
        retries: 6,
        offset: 750,
        agent: discordAgent
    }
});

commandHandler(client);
eventHandler(client);

let schedulersStarted = false;
let isShuttingDown = false;

async function startBot() {
    const MAX_RETRIES = 5;
    const RETRY_DELAY_MS = 10000;

    let loggedIn = false;

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
        try {
            await connectDatabase();

            if (!loggedIn) {
                await client.login(process.env.TOKEN);
                loggedIn = true;
            }

            return;
        } catch (error) {
            console.error(`❌ Attempt ${attempt}/${MAX_RETRIES} failed:`);

            if (isNetworkError(error)) {
                console.error("   ⚠️ مشكلة اتصال مؤقتة — هحاول تاني بعد شوية...");

                if (attempt < MAX_RETRIES) {
                    if (!loggedIn) {
                        client.destroy().catch(() => null);
                    }

                    await new Promise(resolve =>
                        setTimeout(resolve, RETRY_DELAY_MS)
                    );
                    continue;
                }
            }

            console.error(error);
        }
    }

    console.error("❌ فشل تشغيل البوت بعد كل المحاولات.");
    process.exit(1);
}

client.once("clientReady", async () => {
    console.log(`🟢 ${client.user.tag} is online!`);

    try {
        const cfg = await getBotConfig();
        if (cfg?.botPresenceStatus) {
            client.user.setPresence({ status: cfg.botPresenceStatus });
        }
    } catch {
        // ignore presence restore error
    }

    // مزامنة حالة البوت (Online / Idle / DND / Invisible) من قاعدة البيانات كل 10 ثوانٍ لتطبيق تغييرات الويب فورًا
    let lastPresenceStatus = null;
    setInterval(async () => {
        try {
            if (!client.isReady()) return;
            const BotConfig = require("./database/models/BotConfig");
            const doc = await BotConfig.findOne({ key: "main" }).select("botPresenceStatus").lean();
            const nextStatus = doc?.botPresenceStatus || "online";
            if (nextStatus !== lastPresenceStatus) {
                client.user.setPresence({ status: nextStatus });
                lastPresenceStatus = nextStatus;
            }
        } catch {
            // ignore periodic presence sync error
        }
    }, 10000);

    for (const guild of client.guilds.cache.values()) {
        guild.members
            .fetch()
            .then(members =>
                console.log(`👥 Loaded ${members.size} members from ${guild.name}`)
            )
            .catch(() => console.log(`⚠️ تعذر تحميل أعضاء ${guild.name}`));

        cacheGuildInvites(guild);
    }

    setLogClient(client);

    if (!process.env.LOG_CHANNEL_ID) {
        console.log(
            "⚠️ LOG_CHANNEL_ID مش متسجل في .env — اللوج هيتسجل في قاعدة البيانات بس"
        );
    } else {
        sendBotLog(client, {
            content: whitelistMentions,
            color: 0x2ECC71,
            title: "🟢 البوت اشتغل الآن",
            description:
                `تم تشغيل البوت **${client.user.tag}** بنجاح وهو متصل الآن بقاعدة البيانات وديسكورد.`
        }).catch(() => null);
    }

    if (schedulersStarted) {
        return;
    }

    schedulersStarted = true;

    startLeaveRoleScheduler(client);
    startWarnRoleScheduler(client);
    ensureFormsPinned(client);
    ensureCraftingFormExists(client)
        .then(() => ensureLaundryFormExists(client))
        .catch((e) => console.error("❌ Crafting/Laundry Form Init Error:", e.message));
});

client.on("inviteCreate", (invite) => {
    if (invite.guild) cacheGuildInvites(invite.guild);
});

client.on("inviteDelete", (invite) => {
    if (invite.guild) cacheGuildInvites(invite.guild);
});

client.on("shardDisconnect", (event, shardId) => {
    console.warn(`🔴 Shard ${shardId} disconnected (code: ${event?.code ?? "unknown"})`);
    if (!isShuttingDown) {
        sendBotLog(client, {
            content: whitelistMentions,
            color: 0xE74C3C,
            title: "🔴 البوت فصل عن ديسكورد",
            description: `انقطع اتصال البوت بديسكورد (Shard ${shardId}, Code: ${event?.code ?? "unknown"}).`
        }).catch(() => null);
    }
});

client.on("shardResume", (shardId) => {
    console.log(`🟢 Shard ${shardId} resumed`);
    sendBotLog(client, {
        content: whitelistMentions,
        color: 0x2ECC71,
        title: "🟢 البوت رجع اتصل تاني",
        description: `تمت إعادة اتصال البوت بديسكورد بنجاح (Shard ${shardId}).`
    }).catch(() => null);
});

async function handleShutdown(signal) {
    if (isShuttingDown) return;
    isShuttingDown = true;

    console.log(`🛑 Received ${signal} — shutting down bot...`);

    try {
        await Promise.race([
            sendBotLog(client, {
                content: whitelistMentions,
                color: 0xE74C3C,
                title: "🔴 البوت هيفصل الآن",
                description: `تم إرسال إشارة إيقاف للبوت (${signal}). البوت بيتقفل دلوقتي.`
            }),
            new Promise((resolve) => setTimeout(resolve, 3000))
        ]);
    } catch {
        // ignore log errors on shutdown
    }

    client.destroy();
    process.exit(0);
}

process.on("SIGINT", () => handleShutdown("SIGINT"));
process.on("SIGTERM", () => handleShutdown("SIGTERM"));

startBot();
