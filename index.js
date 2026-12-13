'use strict';

require('dotenv').config();
const {
  Client,
  GatewayIntentBits,
  Events,
  SlashCommandBuilder,
  PermissionFlagsBits,
  InteractionContextType,
  MessageFlags,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  EmbedBuilder,
} = require('discord.js');
const config = require('./config.json');
const { previewReport, runSetup } = require('./setup');

const token = process.env.DISCORD_TOKEN;
if (!token) {
  console.error('Missing DISCORD_TOKEN. Copy .env.example to .env and paste the bot token.');
  process.exit(1);
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const running = new Set();

const command = new SlashCommandBuilder()
  .setName('setup-server')
  .setDescription('Venice RP: rebuild this server from config.json')
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((s) => s.setName('preview').setDescription('Show what would be deleted and created (changes nothing)'))
  .addSubcommand((s) => s.setName('run').setDescription('Delete ALL channels and roles and build the server from config.json'));

const client = new Client({ intents: [GatewayIntentBits.Guilds] });

async function registerFor(guild) {
  try {
    await guild.commands.set([command.toJSON()]);
    console.log(`Commands registered in "${guild.name}".`);
  } catch (e) {
    console.error(`Could not register commands in "${guild.name}":`, e.message);
  }
}

client.once(Events.ClientReady, async (c) => {
  console.log(`Logged in as ${c.user.tag}`);
  for (const guild of c.guilds.cache.values()) await registerFor(guild);
});
client.on(Events.GuildCreate, registerFor);

const bar = (done, total) => {
  const size = 20;
  const filled = total ? Math.round((done / total) * size) : size;
  return '█'.repeat(filled) + '░'.repeat(size - filled);
};

client.on(Events.InteractionCreate, async (interaction) => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'setup-server') return;

  const guild = interaction.guild;
  if (!guild) return;

  if (interaction.user.id !== guild.ownerId) {
    await interaction.reply({ content: 'Only the server owner can use this command.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (running.has(guild.id)) {
    await interaction.reply({ content: 'A setup is already running on this server.', flags: MessageFlags.Ephemeral });
    return;
  }

  const sub = interaction.options.getSubcommand();
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  try {
    const { embed, file, problems } = await previewReport(guild, interaction.channelId);

    if (sub === 'preview') {
      await interaction.editReply({ embeds: [embed], files: [file] });
      return;
    }

    if (problems.length) {
      await interaction.editReply({ content: 'Fix config.json first:\n' + problems.slice(0, 10).join('\n'), embeds: [], files: [] });
      return;
    }

    // sub === 'run': pytanie o potwierdzenie
    const warn = new EmbedBuilder(embed.toJSON())
      .setColor('#e74c3c')
      .setTitle('This will delete EVERYTHING and rebuild the server')
      .setFooter({ text: 'You have 60 seconds. This cannot be undone.' });
    const row = new ActionRowBuilder().addComponents(
      new ButtonBuilder().setCustomId('venice-confirm').setLabel('Confirm: delete everything and rebuild').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('venice-cancel').setLabel('Cancel').setStyle(ButtonStyle.Secondary)
    );
    const msg = await interaction.editReply({ embeds: [warn], files: [file], components: [row] });

    let btn;
    try {
      btn = await msg.awaitMessageComponent({
        componentType: ComponentType.Button,
        filter: (i) => i.user.id === guild.ownerId,
        time: 60_000,
      });
    } catch (e) {
      await interaction.editReply({ content: 'Timed out. Nothing was changed.', embeds: [], files: [], components: [] });
      return;
    }
    if (btn.customId === 'venice-cancel') {
      await btn.update({ content: 'Cancelled. Nothing was changed.', embeds: [], files: [], components: [] });
      return;
    }
    await btn.update({ content: 'Starting...', embeds: [], files: [], components: [] });

    running.add(guild.id);
    let last = 0;
    const progress = async (stage, done, total) => {
      const now = Date.now();
      if (done !== total && now - last < 1500) return;
      last = now;
      await interaction.editReply({ content: `**${stage}**\n${bar(done, total)} ${done}/${total}` }).catch(() => {});
    };

    const { report, summary } = await runSetup(guild, { invokingChannelId: interaction.channelId, progress });

    const keep = Number((config.settings && config.settings.keepInvokingChannelSeconds) ?? 20);
    await interaction
      .editReply({ content: `Done. Details are in the staff channel bot-commands. This channel will be deleted in ${keep} seconds.`, embeds: [summary] })
      .catch(() => {});

    try {
      const owner = await guild.fetchOwner();
      await owner.send({ content: `Setup of "${guild.name}" finished.`, embeds: [summary] });
    } catch (e) {
      // wlasciciel ma wylaczone DM, raport jest i tak na kanale bot-commands
    }

    await sleep(keep * 1000);
    try {
      const old = await guild.channels.fetch(interaction.channelId);
      if (old) await old.delete('Venice RP setup finished');
    } catch (e) {
      console.warn('Could not delete the invoking channel:', e.message);
    }
    if (report.warnings.length) console.warn('Warnings:\n' + report.warnings.join('\n'));
  } catch (e) {
    console.error(e);
    await interaction.editReply({ content: `Setup failed: ${e.message}`, embeds: [], files: [], components: [] }).catch(() => {});
  } finally {
    running.delete(guild.id);
  }
});

process.on('unhandledRejection', (e) => console.error('Unhandled rejection:', e));

client.login(token);
