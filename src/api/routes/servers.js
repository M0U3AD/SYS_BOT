const express = require('express');
const router = express.Router();
const { EmbedBuilder, ActionRowBuilder, ButtonBuilder, ButtonStyle } = require('discord.js');
const { authMiddleware } = require('../middleware/auth');
const store = require('../data/store');
const { getGuildConfig, updateGuildConfig } = require('../../database/utils/GuildConfig');
const { syncDiscordAutoMod } = require('../../utils/discordAutoMod');

function canManageGuild(req, guildId) {
  if (req.session.admin) return true;
  const userGuild = (req.session.guilds || []).find(guild => guild.id === guildId);
  if (!userGuild) return false;

  const permissions = BigInt(userGuild.permissions || 0);
  return (permissions & 0x20n) === 0x20n || (permissions & 0x8n) === 0x8n;
}

function isTextChannel(channel) {
  return channel && (channel.type === 0 || channel.type === 5);
}

module.exports = function (client) {
  router.get('/', authMiddleware, (req, res) => {
    if (req.session.admin) {
      const servers = client.guilds.cache.map(guild => ({
        id: guild.id,
        name: guild.name,
        icon: guild.icon,
        owner: guild.ownerId,
        permissions: '8',
        botJoined: true,
        memberCount: guild.memberCount,
      }));
      return res.json({ servers });
    }

    const userGuilds = req.session.guilds || [];

    const botGuildIds = new Set(client.guilds.cache.map(g => g.id));

    const servers = userGuilds.map(g => ({
      id: g.id,
      name: g.name,
      icon: g.icon,
      owner: g.owner,
      permissions: g.permissions,
      botJoined: botGuildIds.has(g.id),
      memberCount: client.guilds.cache.get(g.id)?.memberCount || null,
    }));

    const manageable = servers.filter(g => {
      const permissions = BigInt(g.permissions || 0);
      return (permissions & 0x20n) === 0x20n || (permissions & 0x8n) === 0x8n;
    });

    res.json({ servers: manageable });
  });

  router.get('/:id/settings', authMiddleware, (req, res) => {
    if (!canManageGuild(req, req.params.id)) return res.status(403).json({ error: 'Manage Server permission required' });
    const guild = client.guilds.cache.get(req.params.id);
    if (!guild) return res.status(404).json({ error: 'Bot not in this server' });

    getGuildConfig(guild.id).then(config => res.json({
      guild: {
        id: guild.id,
        name: guild.name,
        icon: guild.iconURL({ dynamic: true }),
        memberCount: guild.memberCount,
        owner: guild.ownerId,
        channels: guild.channels.cache.filter(isTextChannel).map(c => ({ id: c.id, name: c.name, type: c.type })),
        roles: guild.roles.cache
          .filter(role => role.id !== guild.id && !role.managed)
          .sort((a, b) => a.position - b.position)
          .map(role => ({ id: role.id, name: role.name })),
      },
      settings: {
        welcome: config.welcome,
        automod: config.moderation.automod,
        reactionRoles: config.reactionRoles || [],
      },
    })).catch(error => {
      console.error('Dashboard settings read failed:', error);
      res.status(500).json({ error: 'Could not load server settings' });
    });
  });

  router.put('/:id/settings', authMiddleware, async (req, res) => {
    if (!canManageGuild(req, req.params.id)) return res.status(403).json({ error: 'Manage Server permission required' });
    const guild = client.guilds.cache.get(req.params.id);
    if (!guild) return res.status(404).json({ error: 'Bot not in this server' });

    const updates = {};
    const welcome = req.body.welcome;
    const automod = req.body.automod;

    if (welcome && typeof welcome === 'object') {
      if (typeof welcome.enabled === 'boolean') updates['welcome.enabled'] = welcome.enabled;
      if (typeof welcome.message === 'string' && welcome.message.length <= 2000) updates['welcome.message'] = welcome.message;
      else if (welcome.message !== undefined) return res.status(400).json({ error: 'Welcome message must be 2000 characters or fewer' });

      if (welcome.imageUrl !== undefined) {
        const imageUrl = String(welcome.imageUrl).trim();
        if (imageUrl.length > 2048) return res.status(400).json({ error: 'Image URL is too long' });
        if (imageUrl) {
          try {
            if (new URL(imageUrl).protocol !== 'https:') throw new Error();
          } catch {
            return res.status(400).json({ error: 'Welcome image must use a valid HTTPS URL' });
          }
        }
        updates['welcome.imageUrl'] = imageUrl;
      }

      if (welcome.channelId !== undefined) {
        if (welcome.channelId && !isTextChannel(guild.channels.cache.get(welcome.channelId))) {
          return res.status(400).json({ error: 'Choose a text or announcement channel for welcome messages' });
        }
        updates['welcome.channelId'] = welcome.channelId;
      }
    }

    if (automod && typeof automod === 'object') {
      for (const key of ['enabled', 'antiSpam', 'antiLink', 'antiInvite', 'antiScam', 'antiNudity']) {
        if (typeof automod[key] === 'boolean') updates['moderation.automod.' + key] = automod[key];
      }
      if (automod.maxMentions !== undefined) {
        const maxMentions = Number(automod.maxMentions);
        if (!Number.isInteger(maxMentions) || maxMentions < 1 || maxMentions > 20) {
          return res.status(400).json({ error: 'Max mentions must be between 1 and 20' });
        }
        updates['moderation.automod.maxMentions'] = maxMentions;
      }
      if (automod.badWords !== undefined) {
        if (!Array.isArray(automod.badWords) || automod.badWords.length > 100 || automod.badWords.some(word => typeof word !== 'string' || word.length > 58)) {
          return res.status(400).json({ error: 'Blocked words must be a list of up to 100 words (58 characters each)' });
        }
        updates['moderation.automod.badWords'] = automod.badWords.map(word => word.trim().toLowerCase()).filter(Boolean);
      }
      if (automod.logChannelId !== undefined) {
        if (automod.logChannelId && !isTextChannel(guild.channels.cache.get(automod.logChannelId))) {
          return res.status(400).json({ error: 'Choose a text or announcement channel for automod logs' });
        }
        updates['moderation.automod.logChannelId'] = automod.logChannelId;
      }
    }

    if (!Object.keys(updates).length) return res.status(400).json({ error: 'No supported settings were provided' });

    try {
      const config = await updateGuildConfig(guild.id, updates);
      if (Object.keys(updates).some(key => key.startsWith('moderation.automod.'))) {
        try {
          await syncDiscordAutoMod(guild, config.moderation.automod);
        } catch (error) {
          console.error(`Could not sync AutoMod rules for ${guild.name}:`, error);
          return res.status(400).json({ error: 'Settings were saved, but Discord AutoMod could not be updated. Give the bot Manage Server permission, then restart it.' });
        }
      }
      store.addLog('Settings Updated', `Welcome/automod settings updated for ${guild.name}`, 'system');
      res.json({ settings: { welcome: config.welcome, automod: config.moderation.automod } });
    } catch (error) {
      console.error('Dashboard settings update failed:', error);
      res.status(500).json({ error: 'Could not save server settings' });
    }
  });

  router.post('/:id/reaction-roles', authMiddleware, async (req, res) => {
    if (!canManageGuild(req, req.params.id)) return res.status(403).json({ error: 'Manage Server permission required' });
    const guild = client.guilds.cache.get(req.params.id);
    if (!guild) return res.status(404).json({ error: 'Bot not in this server' });

    const { title, message, image, channelId, roles } = req.body || {};
    if (typeof title !== 'string' || !title.trim() || title.length > 256) return res.status(400).json({ error: 'Title is required and must be 256 characters or fewer' });
    if (typeof message !== 'string' || message.length > 3000) return res.status(400).json({ error: 'Message must be 3000 characters or fewer' });
    if (!Array.isArray(roles) || roles.length < 1 || roles.length > 25) return res.status(400).json({ error: 'Choose between 1 and 25 roles' });
    if (typeof channelId !== 'string' || !isTextChannel(guild.channels.cache.get(channelId))) return res.status(400).json({ error: 'Choose a text or announcement channel' });

    const channel = guild.channels.cache.get(channelId);
    const botMember = guild.members.me;
    const channelPermissions = botMember && channel.permissionsFor(botMember);
    if (!channelPermissions?.has('SendMessages') || !channelPermissions.has('EmbedLinks')) {
      return res.status(400).json({ error: 'The bot needs Send Messages and Embed Links permissions in that channel' });
    }
    if (!botMember.permissions.has('ManageRoles')) return res.status(400).json({ error: 'The bot needs Manage Roles permission to assign reaction roles' });

    const seenRoles = new Set();
    const seenEmojis = new Set();
    const pairs = [];
    for (const item of roles) {
      const role = guild.roles.cache.get(String(item?.roleId || ''));
      const emoji = typeof item?.emoji === 'string' ? item.emoji.trim() : '';
      if (!role || role.managed || role.position >= botMember.roles.highest.position) return res.status(400).json({ error: 'A selected role is missing, managed, or above the bot\'s highest role' });
      if (!emoji || emoji.length > 100 || seenRoles.has(role.id) || seenEmojis.has(emoji)) return res.status(400).json({ error: 'Each role and emoji must be valid and unique' });
      seenRoles.add(role.id);
      seenEmojis.add(emoji);
      pairs.push({ roleId: role.id, roleName: role.name, label: String(item.label || role.name).slice(0, 80), emoji });
    }

    const imageUrl = typeof image === 'string' ? image.trim() : '';
    if (imageUrl) {
      try {
        if (imageUrl.length > 2048 || new URL(imageUrl).protocol !== 'https:') throw new Error();
      } catch {
        return res.status(400).json({ error: 'Image URL must be a valid HTTPS URL' });
      }
    }

    const description = [message.trim(), pairs.map(pair => `${pair.emoji} <@&${pair.roleId}>`).join('\n')].filter(Boolean).join('\n\n');
    if (description.length > 4096) return res.status(400).json({ error: 'Message and role list are too long for a Discord embed' });

    const embed = new EmbedBuilder().setColor('#5865F2').setTitle(title.trim()).setDescription(description || '\u200b');
    if (imageUrl) embed.setImage(imageUrl);
    const rows = [];
    for (let i = 0; i < pairs.length; i += 5) {
      const row = new ActionRowBuilder();
      for (let j = i; j < Math.min(i + 5, pairs.length); j++) {
        const pair = pairs[j];
        row.addComponents(new ButtonBuilder()
          .setCustomId(`rr_toggle_${j}`)
          .setLabel(pair.label || pair.roleName.slice(0, 80))
          .setStyle(ButtonStyle.Success)
          .setEmoji(pair.emoji));
      }
      rows.push(row);
    }

    try {
      const sent = await channel.send({ embeds: [embed], components: rows, allowedMentions: { parse: [] } });
      try {
        const config = await getGuildConfig(guild.id);
        const reactionRole = {
          messageId: sent.id,
          channelId: channel.id,
          title: title.trim(),
          message: message.trim(),
          image: imageUrl,
          roles: pairs,
        };
        await updateGuildConfig(guild.id, { reactionRoles: [...(config.reactionRoles || []), reactionRole] });
        store.addLog('Reaction Role Created', `Reaction role setup created for ${guild.name}`, 'system');
        return res.status(201).json({ reactionRole });
      } catch (error) {
        await sent.delete().catch(() => {});
        throw error;
      }
    } catch (error) {
      console.error('Dashboard reaction role create failed:', error);
      return res.status(400).json({ error: 'Could not publish the reaction role message. Check the bot\'s channel permissions and emoji values.' });
    }
  });

  router.delete('/:id/reaction-roles/:messageId', authMiddleware, async (req, res) => {
    if (!canManageGuild(req, req.params.id)) return res.status(403).json({ error: 'Manage Server permission required' });
    const guild = client.guilds.cache.get(req.params.id);
    if (!guild) return res.status(404).json({ error: 'Bot not in this server' });

    try {
      const config = await getGuildConfig(guild.id);
      const found = (config.reactionRoles || []).find(item => item.messageId === req.params.messageId);
      if (!found) return res.status(404).json({ error: 'Reaction role message not found' });
      await updateGuildConfig(guild.id, { reactionRoles: config.reactionRoles.filter(item => item.messageId !== req.params.messageId) });
      const channel = guild.channels.cache.get(found.channelId);
      if (channel?.isTextBased()) {
        const message = await channel.messages.fetch(found.messageId).catch(() => null);
        if (message) await message.delete().catch(() => {});
      }
      store.addLog('Reaction Role Deleted', `Reaction role setup removed for ${guild.name}`, 'system');
      return res.json({ ok: true });
    } catch (error) {
      console.error('Dashboard reaction role delete failed:', error);
      return res.status(500).json({ error: 'Could not delete the reaction role setup' });
    }
  });

  return router;
};
