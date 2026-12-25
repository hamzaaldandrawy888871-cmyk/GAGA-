const { Events, AuditLogEvent } = require("discord.js");
const { getBotConfig } = require("../utils/permissions");
const { sendBotLog } = require("../utils/logChannel");
const {
    getWarnRoleIds,
    getFakhanyRoleIds,
    syncSingleMemberWithDiscord
} = require("../utils/taskForm");

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function findSelfRoleAuditEntry(guild, userId) {
    for (let attempt = 0; attempt < 2; attempt++) {
        if (attempt > 0) {
            await sleep(800);
        }

        const logs = await guild
            .fetchAuditLogs({ type: AuditLogEvent.MemberRoleUpdate, limit: 5 })
            .catch(() => null);
        if (!logs) continue;

        const now = Date.now();
        const selfEntry = logs.entries.find(
            (e) =>
                e.targetId === userId &&
                e.executorId === userId &&
                now - e.createdTimestamp < 20000
        );

        if (selfEntry) return selfEntry;
    }
    return null;
}

async function enforceNoSelfRoleChange(oldMember, newMember) {
    try {
        const config = await getBotConfig();
        if (!config?.noSelfRoleUserIds?.includes(newMember.id)) {
            return false;
        }

        const oldRoles = oldMember.roles?.cache;
        const newRoles = newMember.roles?.cache;
        if (!oldRoles || !newRoles) return false;

        const added = [...newRoles.keys()].filter((id) => !oldRoles.has(id));
        const removed = [...oldRoles.keys()].filter((id) => !newRoles.has(id));
        if (!added.length && !removed.length) return false;

        const selfEntry = await findSelfRoleAuditEntry(newMember.guild, newMember.id);
        if (!selfEntry) return false;

        if (added.length) {
            await newMember.roles.remove(added).catch(() => null);
        }
        if (removed.length) {
            await newMember.roles.add(removed).catch(() => null);
        }

        sendBotLog(newMember.client, {
            color: 0xE74C3C,
            title: "🚫 منع تعديل رولات النفس",
            description:
                `حاول <@${newMember.id}> تعديل رولاته بنفسه وتم التراجع عن التعديل تلقائيًا.`
        }).catch(() => null);

        return true;
    } catch (error) {
        console.error("❌ enforceNoSelfRoleChange Error:", error.message);
        return false;
    }
}

module.exports = {
    name: Events.GuildMemberUpdate,

    async execute(oldMember, newMember) {
        try {
            // 1) منع تعديل رولات النفس لمن في القائمة
            const reverted = await enforceNoSelfRoleChange(oldMember, newMember);
            if (reverted) return;

            // 2) مزامنة رولات الفكهاني + رولات الورنات مع الفورم
            const trackedRoles = [
                ...getWarnRoleIds().filter(Boolean),
                ...getFakhanyRoleIds()
            ];
            if (!trackedRoles.length) return;

            const changed = trackedRoles.some(
                (roleId) =>
                    oldMember.roles?.cache?.has(roleId) !==
                    newMember.roles?.cache?.has(roleId)
            );

            if (!changed) return;

            await syncSingleMemberWithDiscord(newMember, newMember.client);
        } catch (error) {
            console.error("❌ GuildMemberUpdate Error:", error);
        }
    }
};
