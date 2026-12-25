const fs = require("fs");
const path = require("path");

module.exports = (client) => {

    const eventsPath = path.join(process.cwd(), "events");

    if (!fs.existsSync(eventsPath)) {
        fs.mkdirSync(eventsPath);
    }

    const eventFiles = fs
        .readdirSync(eventsPath)
        .filter(file => file.endsWith(".js"));

    for (const file of eventFiles) {
        const filePath = path.join(eventsPath, file);
        const event = require(filePath);

        const safeExecute = (...args) => {
            Promise.resolve(event.execute(...args)).catch(error => {
                console.error(
                    `❌ Error in event "${event.name}":`,
                    error
                );
            });
        };

        if (event.once) {
            client.once(event.name, safeExecute);
        } else {
            client.on(event.name, safeExecute);
        }

        console.log(`✅ Loaded event: ${event.name}`);
    }
};
