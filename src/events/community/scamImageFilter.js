const { GatewayIntentBits, PermissionsBitField } = require('discord.js');
const { createWorker } = require('tesseract.js');
const { getGuildConfig } = require('../../database/utils/GuildConfig');
const Log = require('../../database/models/Log');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
let workerPromise;
let scanQueue = Promise.resolve();

function looksLikeCryptoScam(text) {
  const normalized = text.toLowerCase().replace(/[^a-z0-9:$ ]/g, ' ');
  const crypto = /\b(?:usdc|usdt|bitcoin|btc|ethereum|eth|crypto|wallet)\b/.test(normalized);
  const transaction = /\b(?:withdraw(?:al)?|deposit|transfer|payout|payment|received)\b/.test(normalized);
  const completed = /\b(?:success(?:ful)?|completed|confirmed|received)\b/.test(normalized);
  const action = /\b(?:continue|claim|verify|connect|unlock|bonus|click|view on block explorer)\b/.test(normalized);
  return crypto && transaction && completed && action;
}

async function getWorker() {
  if (!workerPromise) workerPromise = createWorker('eng');
  return workerPromise;
}

async function scanAttachment(attachment) {
  if (!attachment.contentType?.startsWith('image/')) return false;
  if (attachment.size > MAX_IMAGE_BYTES) return false;

  const response = await fetch(attachment.url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) return false;
  const length = Number(response.headers.get('content-length') || 0);
  if (length > MAX_IMAGE_BYTES) return false;
  const image = Buffer.from(await response.arrayBuffer());
  if (image.length > MAX_IMAGE_BYTES) return false;

  const worker = await getWorker();
  const { data } = await worker.recognize(image);
  return looksLikeCryptoScam(data.text || '');
}

module.exports = {
  name: 'messageCreate',
  once: false,
  async execute(message, client) {
    if (!client.options.intents.has(GatewayIntentBits.MessageContent)) return;
    if (!message.guild || message.author?.bot || !message.attachments?.size) return;
    if (message.member?.permissions.has(PermissionsBitField.Flags.ManageMessages)) return;

    try {
      const config = await getGuildConfig(message.guild.id);
      const settings = config.moderation?.automod;
      if (!settings?.enabled || !settings.antiScam) return;

      const images = [...message.attachments.values()]
        .filter(item => item.contentType?.startsWith('image/'))
        .slice(0, 2);
      if (!images.length) return;

      let matched = false;
      for (const attachment of images) {
        // Keep OCR work serial so image bursts cannot spawn many CPU-heavy workers.
        const scan = scanQueue.then(() => scanAttachment(attachment));
        scanQueue = scan.catch(() => false);
        if (await scan) {
          matched = true;
          break;
        }
      }
      if (!matched) return;

      await message.delete();
      await Log.addLog(
        message.guild.id,
        'mod',
        'scam_image_delete',
        '',
        message.author.id,
        'Removed an image suspected of showing a crypto scam',
        message.channel.id,
        message.id,
      );

      const logChannelId = settings.logChannelId;
      const logChannel = logChannelId && message.guild.channels.cache.get(logChannelId);
      if (logChannel?.isTextBased()) {
        await logChannel.send(`Removed a suspected crypto scam image from <@${message.author.id}> in <#${message.channel.id}>.`);
      }
    } catch (error) {
      console.error('Scam image scan failed:', error);
    }
  },
};
