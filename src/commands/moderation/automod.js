const { SlashCommandBuilder, PermissionFlagsBits, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { successEmbed, errorEmbed, infoEmbed, modEmbed, COLORS } = require('../../utils/embeds');
const emojis = require('../../utils/emojis');
const { getGuildConfig, updateGuildConfig } = require('../../database/utils/GuildConfig');
const { getT } = require('../../i18n');
const { syncDiscordAutoMod } = require('../../utils/discordAutoMod');

async function saveAutoModConfig(guild, updates) {
  const config = await getGuildConfig(guild.id);
  const settings = { ...config.moderation.automod };
  const prefix = 'moderation.automod.';
  for (const [key, value] of Object.entries(updates)) {
    if (key.startsWith(prefix)) settings[key.slice(prefix.length)] = value;
  }
  await syncDiscordAutoMod(guild, settings);
  return updateGuildConfig(guild.id, updates);
}

module.exports = {
  name: 'automod',
  description: 'Configure auto-moderation rules',
  usage: '!automod enable | !automod disable | !automod config | !automod scam|nudity on|off',
  slash: new SlashCommandBuilder()
    .setName('automod')
    .setDescription('Configure auto-moderation')
    .addSubcommand(sub => sub.setName('enable').setDescription('Enable automod'))
    .addSubcommand(sub => sub.setName('disable').setDescription('Disable automod'))
    .addSubcommand(sub => sub
      .setName('config')
      .setDescription('Configure automod settings')
      .addBooleanOption(opt => opt.setName('anti_spam').setDescription('Enable anti-spam'))
      .addBooleanOption(opt => opt.setName('anti_link').setDescription('Enable anti-link'))
      .addBooleanOption(opt => opt.setName('anti_invite').setDescription('Enable anti-invite'))
      .addBooleanOption(opt => opt.setName('anti_scam').setDescription('Filter likely scam messages'))
      .addBooleanOption(opt => opt.setName('anti_nudity').setDescription('Filter explicit nudity text'))
      .addIntegerOption(opt => opt.setName('max_mentions').setDescription('Max mentions before action').setMinValue(1).setMaxValue(20))
      .addStringOption(opt => opt.setName('bad_words').setDescription('Comma-separated bad words'))
      .addChannelOption(opt => opt.setName('log_channel').setDescription('Channel for automod logs')))
    .addSubcommand(sub => sub
      .setName('word')
      .setDescription('Add/remove bad words')
      .addStringOption(opt => opt.setName('action').setDescription('Action').setRequired(true)
        .addChoices({ name: 'Add', value: 'add' }, { name: 'Remove', value: 'remove' }))
      .addStringOption(opt => opt.setName('word').setDescription('Word').setRequired(true)))
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild),

  async execute(message, args) {
    const t = await getT(message.guild.id);

    if (!message.member.permissions.has('ManageGuild')) {
      return message.reply({ embeds: [errorEmbed('Access Denied', t('MOD_ACCESS_DENIED', 'Manage Server'))] });
    }

    if (args[0] === 'enable') {
      await saveAutoModConfig(message.guild, { 'moderation.automod.enabled': true });
      return message.reply({ embeds: [successEmbed('AutoMod Enabled', emojis.shield + ' ' + t('MOD_AUTOMOD_ENABLED') + '\nUse `/automod config` to configure rules.')] });
    }

    if (args[0] === 'disable') {
      await saveAutoModConfig(message.guild, { 'moderation.automod.enabled': false });
      return message.reply({ embeds: [infoEmbed('AutoMod Disabled', emojis.shield + ' ' + t('MOD_AUTOMOD_DISABLED'))] });
    }

    if (args[0] === 'config') {
      const config = await getGuildConfig(message.guild.id);
      const a = config.moderation.automod;

      const embed = modEmbed(emojis.shield, t('MOD_AUTOMOD_TITLE'), [
        { name: emojis.bolt + ' Status', value: t('MOD_AUTOMOD_STATUS', a.enabled), inline: true },
        { name: emojis.bolt + ' Anti-Spam', value: t('MOD_AUTOMOD_ON', a.antiSpam), inline: true },
        { name: emojis.link + ' Anti-Link', value: t('MOD_AUTOMOD_ON', a.antiLink), inline: true },
        { name: emojis.link + ' Anti-Invite', value: t('MOD_AUTOMOD_ON', a.antiInvite), inline: true },
        { name: 'Scam Filter', value: t('MOD_AUTOMOD_ON', a.antiScam), inline: true },
        { name: 'Nudity Text Filter', value: t('MOD_AUTOMOD_ON', a.antiNudity), inline: true },
        { name: emojis.warning + ' Max Mentions', value: '' + a.maxMentions, inline: true },
        { name: emojis.trash + ' Bad Words', value: a.badWords.length + ' word(s)', inline: true },
        { name: emojis.channel + ' Log Channel', value: a.logChannelId ? '<#' + a.logChannelId + '>' : 'Not set', inline: true },
      ], { color: COLORS.primary });

      return message.reply({ embeds: [embed] });
    }

    if (args[0] === 'scam' || args[0] === 'nudity') {
      const enabled = args[1] === 'on' ? true : args[1] === 'off' ? false : null;
      if (enabled === null) {
        return message.reply({ embeds: [errorEmbed('Invalid Usage', '`!automod scam on|off` or `!automod nudity on|off`')] });
      }
      const setting = args[0] === 'scam' ? 'antiScam' : 'antiNudity';
      await saveAutoModConfig(message.guild, { ['moderation.automod.' + setting]: enabled });
      return message.reply({ embeds: [successEmbed('AutoMod Updated', args[0] + ' filter ' + (enabled ? 'enabled.' : 'disabled.'))] });
    }

    if (args[0] === 'word') {
      const action = args[1];
      const word = args[2] ? args[2].toLowerCase() : null;
      if (!action || !word) {
        return message.reply({ embeds: [errorEmbed('Invalid Usage', t('MOD_AUTOMOD_INVALID_USAGE'))] });
      }
      if (word.length > 58) {
        return message.reply({ embeds: [errorEmbed('Invalid Word', 'AutoMod words must be 58 characters or fewer.')] });
      }

      const config = await getGuildConfig(message.guild.id);
      let words = config.moderation.automod.badWords || [];

      if (action === 'add') {
        if (words.includes(word)) return message.reply({ embeds: [errorEmbed('Duplicate', t('MOD_AUTOMOD_WORD_DUPLICATE'))] });
        words.push(word);
      } else {
        words = words.filter(function(w) { return w !== word; });
      }

      await saveAutoModConfig(message.guild, { 'moderation.automod.badWords': words });
      return message.reply({ embeds: [successEmbed('Word Updated', emojis.check + ' ' + t('MOD_AUTOMOD_WORD_UPDATED', word, action === 'add' ? 'added to' : 'removed from'))] });
    }

    return message.reply({ embeds: [errorEmbed('Invalid Usage', '`!automod enable|disable|config|word`')] });
  },

  async slashExecute(interaction, client) {
    const t = await getT(interaction.guild.id);
    const sub = interaction.options.getSubcommand();

    if (sub === 'enable') {
      await saveAutoModConfig(interaction.guild, { 'moderation.automod.enabled': true });
      return interaction.reply({ embeds: [successEmbed('AutoMod Enabled', emojis.shield + ' ' + t('MOD_AUTOMOD_ENABLED'))] });
    }

    if (sub === 'disable') {
      await saveAutoModConfig(interaction.guild, { 'moderation.automod.enabled': false });
      return interaction.reply({ embeds: [infoEmbed('AutoMod Disabled', emojis.shield + ' ' + t('MOD_AUTOMOD_DISABLED'))] });
    }

    if (sub === 'config') {
      const update = {};
      const antiSpam = interaction.options.getBoolean('anti_spam');
      const antiLink = interaction.options.getBoolean('anti_link');
      const antiInvite = interaction.options.getBoolean('anti_invite');
      const antiScam = interaction.options.getBoolean('anti_scam');
      const antiNudity = interaction.options.getBoolean('anti_nudity');
      const maxMentions = interaction.options.getInteger('max_mentions');
      const badWords = interaction.options.getString('bad_words');
      const logChannel = interaction.options.getChannel('log_channel');

      if (antiSpam !== null) update['moderation.automod.antiSpam'] = antiSpam;
      if (antiLink !== null) update['moderation.automod.antiLink'] = antiLink;
      if (antiInvite !== null) update['moderation.automod.antiInvite'] = antiInvite;
      if (antiScam !== null) update['moderation.automod.antiScam'] = antiScam;
      if (antiNudity !== null) update['moderation.automod.antiNudity'] = antiNudity;
      if (maxMentions !== null) update['moderation.automod.maxMentions'] = maxMentions;
      if (badWords) {
        const words = badWords.split(',').map(function(w) { return w.trim().toLowerCase(); }).filter(Boolean);
        if (words.length > 100 || words.some(word => word.length > 58)) {
          return interaction.reply({ embeds: [errorEmbed('Invalid Words', 'Provide up to 100 words, each 58 characters or fewer.')], ephemeral: true });
        }
        update['moderation.automod.badWords'] = words;
      }
      if (logChannel) update['moderation.automod.logChannelId'] = logChannel.id;

      if (Object.keys(update).length === 0) {
        const config = await getGuildConfig(interaction.guild.id);
        const a = config.moderation.automod;

        const embed = modEmbed(emojis.shield, t('MOD_AUTOMOD_TITLE'), [
          { name: emojis.bolt + ' Status', value: t('MOD_AUTOMOD_STATUS', a.enabled), inline: true },
          { name: emojis.bolt + ' Anti-Spam', value: t('MOD_AUTOMOD_ON', a.antiSpam), inline: true },
          { name: emojis.link + ' Anti-Link', value: t('MOD_AUTOMOD_ON', a.antiLink), inline: true },
          { name: emojis.link + ' Anti-Invite', value: t('MOD_AUTOMOD_ON', a.antiInvite), inline: true },
          { name: 'Scam Filter', value: t('MOD_AUTOMOD_ON', a.antiScam), inline: true },
          { name: 'Nudity Text Filter', value: t('MOD_AUTOMOD_ON', a.antiNudity), inline: true },
          { name: emojis.warning + ' Max Mentions', value: '' + a.maxMentions, inline: true },
          { name: emojis.trash + ' Bad Words', value: a.badWords.length + ' word(s)', inline: true },
        ], { color: COLORS.primary });

        return interaction.reply({ embeds: [embed], ephemeral: true });
      }

      await saveAutoModConfig(interaction.guild, update);
      return interaction.reply({ embeds: [successEmbed('AutoMod Updated', emojis.check + ' ' + t('MOD_AUTOMOD_UPDATED'))] });
    }

    if (sub === 'word') {
      const action = interaction.options.getString('action');
      const word = interaction.options.getString('word').toLowerCase();
      if (word.length > 58) {
        return interaction.reply({ embeds: [errorEmbed('Invalid Word', 'AutoMod words must be 58 characters or fewer.')], ephemeral: true });
      }
      const config = await getGuildConfig(interaction.guild.id);
      let words = config.moderation.automod.badWords || [];

      if (action === 'add') {
        if (words.includes(word)) return interaction.reply({ embeds: [errorEmbed('Duplicate', t('MOD_AUTOMOD_WORD_DUPLICATE'))], ephemeral: true });
        words.push(word);
      } else {
        words = words.filter(function(w) { return w !== word; });
      }

      await saveAutoModConfig(interaction.guild, { 'moderation.automod.badWords': words });
      return interaction.reply({ embeds: [successEmbed('Word Updated', emojis.check + ' ' + t('MOD_AUTOMOD_WORD_UPDATED', word, action === 'add' ? 'added' : 'removed'))] });
    }
  },
};
