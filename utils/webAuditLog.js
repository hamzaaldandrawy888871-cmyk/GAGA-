const AuditLog = require("../database/models/AuditLog");

/**
 * Records a form usage event in MongoDB AuditLog so it appears in the Web
 * Dashboard logs without posting to the Discord log channel.
 */
async function logWebFormUsage(interaction, action, details) {
    try {
        const displayName =
            interaction.member?.displayName ||
            interaction.user?.globalName ||
            interaction.user?.username ||
            "Unknown";

        await AuditLog.create({
            adminId: interaction.user.id,
            adminUsername: displayName,
            action,
            details: String(details || "").slice(0, 500)
        });
    } catch (err) {
        console.error("⚠️ Web AuditLog Error:", err?.message || err);
    }
}

module.exports = { logWebFormUsage };
