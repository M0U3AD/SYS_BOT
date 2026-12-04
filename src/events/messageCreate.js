const config = require('../../config.json');
const tempVoice = require('../handlers/tempVoice');
const { parseLegacyCommand } = require('../utils/legacyCommandParser');

module.exports = {
  name: 'messageCreate',
  once: false,
  async execute(message, client) {
    if (message.author.bot) return;

    try {
      if (await tempVoice.handleMessage(message)) return;
    } catch (error) {
      console.error('Temp voice text command error:', error);
      await message.reply('The temporary voice command failed. Check the bot permissions and try again.').catch(() => {});
    }

    const input = parseLegacyCommand(message, config.prefix);
    if (!input) return;

    const args = input.split(/ +/);
    const commandName = args.shift().toLowerCase();

    const command = client.commands.get(commandName);
    if (!command) return;

    try {
      await command.execute(message, args, client);
    } catch (error) {
      console.error('Command error [' + commandName + ']:', error);
      const reply = commandName === 'automod'
        ? 'AutoMod could not update Discord rules. Give the bot Manage Server permission and check its logs.'
        : 'There was an error executing that command.';
      message.reply(reply).catch(() => {});
    }
  },
};
