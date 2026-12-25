const BotConfig = require("../database/models/BotConfig");

const WHITELISTED_USER_IDS = (process.env.WHITELISTED_USER_IDS || "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

const RANK_LABELS = {
    owner: "👑 Owner (كل الصلاحيات + ريست)",
    co_owner: "🛡️ Co-Owner (كل الصلاحيات ما عدا الريست)",
    leave_manager: "🏖️ مسئول الإجازات",
    supervisor: "⭐ مشرف عام",
    laundry_manager: "🧼 مسئول غسيل",
    writer: "✍️ كتابة فقط بالبوت"
};

let cachedConfig = null;
let cacheTimestamp = 0;
const CACHE_TTL_MS = 30 * 1000;

function invalidateBotConfigCache() {
    cachedConfig = null;
    cacheTimestamp = 0;
}

async function getBotConfig() {
    const now = Date.now();
    if (cachedConfig && now - cacheTimestamp < CACHE_TTL_MS) {
        return cachedConfig;
    }

    let doc = await BotConfig.findOne({ key: "main" }).lean();
    if (!doc) {
        const defaultWarnRoles = [process.env.GENERAL_SUPERVISOR_ROLE_ID]
            .map((r) => (r || "").trim())
            .filter(Boolean);
        const defaultLeaveRoles = [process.env.LEAVE_MANAGER_ROLE_ID]
            .map((r) => (r || "").trim())
            .filter(Boolean);
        const defaultMoneyRoles = [process.env.MONEY_COLLECTOR_ROLE_ID]
            .map((r) => (r || "").trim())
            .filter(Boolean);

        doc = await BotConfig.findOneAndUpdate(
            { key: "main" },
            {
                $setOnInsert: {
                    key: "main",
                    warnManagerRoles: defaultWarnRoles,
                    leaveManagerRoles: defaultLeaveRoles,
                    moneyCollectorRoles: defaultMoneyRoles,
                    noSelfRoleUserIds: [],
                    userRanks: [],
                    voiceViewRoleIds: []
                }
            },
            { upsert: true, new: true }
        ).lean();
    }

    cachedConfig = doc;
    cacheTimestamp = now;
    return doc;
}

function isWhitelisted(interaction) {
    const userId = interaction.user?.id || interaction.member?.id;
    return Boolean(userId && WHITELISTED_USER_IDS.includes(userId));
}

function getMemberRoleIds(interaction) {
    const roles = interaction.member?.roles;
    if (!roles) return [];
    if (roles.cache) {
        return [...roles.cache.keys()];
    }
    if (Array.isArray(roles)) {
        return roles;
    }
    return [];
}

function hasAnyRole(memberRoleIds, targetRoles = []) {
    if (!targetRoles?.length || !memberRoleIds?.length) return false;
    return targetRoles.some((r) => memberRoleIds.includes(r));
}

async function getUserPermissions(interaction) {
    const envWhitelisted = isWhitelisted(interaction);
    const userId = interaction.user?.id || interaction.member?.id;
    const config = await getBotConfig();
    const memberRoles = getMemberRoleIds(interaction);

    const assignedEntry = Array.isArray(config.userRanks)
        ? config.userRanks.find((r) => r.userId === userId)
        : null;
    const manualRank = assignedEntry?.rank || null;

    const isOwner = envWhitelisted || manualRank === "owner";
    const isCoOwner = manualRank === "co_owner";
    const isWarnManager =
        manualRank === "supervisor" ||
        hasAnyRole(memberRoles, config.warnManagerRoles);
    const isMoneyCollector = hasAnyRole(memberRoles, config.moneyCollectorRoles);
    const isLeaveManager =
        manualRank === "leave_manager" ||
        hasAnyRole(memberRoles, config.leaveManagerRoles);
    const isLaundryManager = manualRank === "laundry_manager";
    const isWriterOnly = manualRank === "writer";

    const hasSupervisorPerms = isOwner || isCoOwner || isWarnManager || isMoneyCollector;
    const hasLeavePerms = isOwner || isCoOwner || isLeaveManager;
    const hasLaundryPerms = isOwner || isCoOwner || isLaundryManager;
    const canSend = hasSupervisorPerms || hasLeavePerms || isWriterOnly;

    return {
        rank: isOwner
            ? "owner"
            : isCoOwner
              ? "co_owner"
              : isLeaveManager
                ? "leave_manager"
                : hasSupervisorPerms
                  ? "supervisor"
                  : isLaundryManager
                    ? "laundry_manager"
                    : isWriterOnly
                      ? "writer"
                      : null,
        isWhitelisted: isOwner,
        isEnvWhitelisted: envWhitelisted,
        isCoOwner,
        isWarnManager,
        isMoneyCollector,
        isLeaveManager,
        isLaundryManager,
        isWriterOnly,
        canOpenAdmin: canSend || hasLaundryPerms,
        canManageWarns: hasSupervisorPerms,
        canManageLeaves: hasLeavePerms,
        canManageLaundry: hasLaundryPerms,
        canSendMessages: canSend,
        canManageMemberRoles: hasSupervisorPerms,
        canManageVoices: hasSupervisorPerms,
        canDeleteOrReset: isOwner || isCoOwner,
        canFullReset: isOwner,
        canConfigureRoles: isOwner,
        isSelfRoleBlocked: Boolean(
            userId &&
            Array.isArray(config.noSelfRoleUserIds) &&
            config.noSelfRoleUserIds.includes(userId)
        )
    };
}

async function hasControlPermission(interaction) {
    const perms = await getUserPermissions(interaction);
    return perms.canOpenAdmin;
}

function parseHexColor(hex, fallback) {
    const clean = String(hex || "").trim().replace(/^#/, "");
    if (/^[0-9a-fA-F]{6}$/.test(clean)) {
        return parseInt(clean, 16);
    }
    return fallback;
}

async function getThemeColors() {
    const config = await getBotConfig();
    const t = config?.themeColors || {};
    return {
        primary: parseHexColor(t.primary, 0x7b2cbf),
        accent: parseHexColor(t.accent, 0x9d4edd),
        warn: parseHexColor(t.warn, 0xff6b6b),
        alert: parseHexColor(t.alert, 0xfff176),
        success: parseHexColor(t.success, 0x2ecc71)
    };
}

module.exports = {
    WHITELISTED_USER_IDS,
    RANK_LABELS,
    isWhitelisted,
    getBotConfig,
    invalidateBotConfigCache,
    getUserPermissions,
    hasControlPermission,
    getThemeColors,
    parseHexColor
};
