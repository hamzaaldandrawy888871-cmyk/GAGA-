require("dotenv").config();

const fs = require("fs");
const path = require("path");
const { REST, Routes } = require("discord.js");

const globalCommands = [];
const guildCommands = [];
const commandsPath = path.join(process.cwd(), "commands");
const commandFiles = fs
    .readdirSync(commandsPath)
    .filter(file => file.endsWith(".js"));

for (const file of commandFiles) {
    const command = require(path.join(commandsPath, file));
    if ("data" in command && "execute" in command) {
        // الأوامر اللي عليها global: true بتتسجل كأوامر عامة
        // (Global) — دي اللي بتشتغل في DM البوت كمان
        if (command.global) {
            globalCommands.push(command.data.toJSON());
        } else {
            guildCommands.push(command.data.toJSON());
        }
        console.log(`✅ Loaded: ${command.data.name}`);
    } else {
        console.log(`⚠️ Skipped: ${file} (ناقص data أو execute)`);
    }
}

const rest = new REST({ version: "10" }).setToken(process.env.TOKEN);

(async () => {
    try {
        if (guildCommands.length) {
            await rest.put(
                Routes.applicationGuildCommands(
                    process.env.CLIENT_ID,
                    process.env.GUILD_ID
                ),
                { body: guildCommands }
            );
            console.log(
                `✅ اتسجلت ${guildCommands.length} أوامر في السيرفر`
            );
        }

        if (globalCommands.length) {
            await rest.put(
                Routes.applicationCommands(process.env.CLIENT_ID),
                { body: globalCommands }
            );
            console.log(
                `✅ اتسجلت ${globalCommands.length} أوامر عامة (Global) — بتشتغل في DM كمان`
            );
        }
    } catch (error) {
        console.error("❌ فشل تسجيل الأوامر:");
        console.error(error);
    }
})();