'use strict';

const { ChannelType, EmbedBuilder, AttachmentBuilder } = require('discord.js');
const config = require('./config.json');
const { buildPlan, validatePlan, renderTree } = require('./plan');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const describe = (e) => `${e && e.code ? `[${e.code}] ` : ''}${e && e.message ? e.message : e}`;
const REASON = 'Venice RP setup';

const VIEW = ['ViewChannel', 'ReadMessageHistory'];
const SEND = ['SendMessages', 'SendMessagesInThreads', 'AddReactions', 'AttachFiles', 'EmbedLinks', 'UseExternalEmojis'];
const VOICE = ['Connect', 'Speak', 'Stream', 'UseVAD'];

// ---------- uprawnienia kanalow ----------

function buildOverwrites(spec, ctx) {
  const map = new Map();
  const set = (id, allow = [], deny = []) => {
    const e = map.get(id) || { allow: new Set(), deny: new Set() };
    for (const p of allow) {
      e.allow.add(p);
      e.deny.delete(p);
    }
    for (const p of deny) {
      e.deny.add(p);
      e.allow.delete(p);
    }
    map.set(id, e);
  };

  const talk = spec.type === 'voice' ? VOICE : SEND;
  const civ = ctx.groups.civilian;
  const gov = ctx.groups.gov;

  switch (spec.preset) {
    case 'info': // wszyscy widza, nikt nie pisze
      set(ctx.everyoneId, VIEW, talk);
      break;
    case 'chat': // widza i pisza cywile, urzedy i firmy
      set(ctx.everyoneId, [], VIEW);
      for (const id of civ) set(id, [...VIEW, ...talk]);
      break;
    case 'readonly': // widza cywile, urzedy i firmy, pisza tylko "writers"
      set(ctx.everyoneId, [], VIEW);
      for (const id of civ) set(id, VIEW, talk);
      break;
    case 'gov': // tylko urzedy hrabstwa i miasta
      set(ctx.everyoneId, [], VIEW);
      for (const id of gov) set(id, [...VIEW, ...talk]);
      break;
    case 'staff': // tylko staff i techniczne
      set(ctx.everyoneId, [], VIEW);
      break;
    default:
      break;
  }

  for (const w of spec.writers || []) {
    for (const id of ctx.groups[w] || []) set(id, [...VIEW, ...talk]);
  }
  for (const id of ctx.groups.staff) set(id, [...VIEW, ...talk, 'ManageMessages']);

  return [...map].map(([id, e]) => ({ id, allow: [...e.allow], deny: [...e.deny] }));
}

// ---------- wiadomosci ----------

function renderText(text, idByKey) {
  return String(text).replace(/\{#([a-z0-9-]+)\}/g, (m, k) => (idByKey[k] ? `<#${idByKey[k]}>` : `#${k}`));
}

function toPayload(msg, idByKey, mainColor) {
  if (msg.type === 'embed') {
    const e = new EmbedBuilder().setColor(msg.color || mainColor);
    if (msg.title) e.setTitle(msg.title);
    if (msg.description) e.setDescription(renderText(msg.description, idByKey));
    if (msg.fields && msg.fields.length) {
      e.addFields(
        msg.fields.map((f) => ({
          name: f.name,
          value: renderText(f.value, idByKey),
          inline: !!f.inline,
        }))
      );
    }
    if (msg.footer) e.setFooter({ text: msg.footer });
    return { embeds: [e] };
  }
  return { content: renderText(msg.content, idByKey) };
}

// ---------- stan serwera ----------

async function collectState(guild, invokingChannelId) {
  const channels = [...(await guild.channels.fetch()).values()].filter(Boolean);
  const roles = [...(await guild.roles.fetch()).values()];
  return {
    delChannels: channels.filter((c) => c.id !== invokingChannelId),
    delRoles: roles.filter((r) => r.id !== guild.id && !r.managed && r.editable),
    keptRoles: roles.filter((r) => r.id !== guild.id && (r.managed || !r.editable)),
  };
}

// ---------- podglad ----------

async function previewReport(guild, invokingChannelId) {
  const plan = buildPlan(config);
  const problems = validatePlan(plan);
  const state = await collectState(guild, invokingChannelId);
  const channelCount = plan.categories.reduce((n, c) => n + 1 + c.channels.length, 0);

  const embed = new EmbedBuilder()
    .setColor(config.style.mainColor || '#1cb54d')
    .setTitle('Setup preview (nothing was changed)')
    .addFields(
      {
        name: 'Will be deleted',
        value: `${state.delChannels.length} channels and categories\n${state.delRoles.length} roles\nThis channel is removed at the very end.`,
      },
      {
        name: 'Will be created',
        value: `${plan.roles.length} roles\n${plan.categories.length} categories\n${channelCount - plan.categories.length} channels`,
      },
      {
        name: 'Will be skipped',
        value: state.keptRoles.length
          ? state.keptRoles.map((r) => r.name).slice(0, 15).join(', ') + '\n(roles of other bots, boosts, or roles above the bot role)'
          : 'Nothing.',
      }
    );
  if (problems.length) {
    embed.addFields({ name: 'Config problems', value: problems.slice(0, 10).join('\n').slice(0, 1000) });
  }
  const file = new AttachmentBuilder(Buffer.from(renderTree(plan), 'utf8'), { name: 'venice-plan.txt' });
  return { embed, file, problems };
}

// ---------- wlasciwy setup ----------

async function runSetup(guild, { invokingChannelId, progress = async () => {} }) {
  const plan = buildPlan(config);
  const problems = validatePlan(plan);
  if (problems.length) throw new Error('config.json has problems:\n' + problems.join('\n'));

  const me = guild.members.me || (await guild.members.fetchMe());
  if (!me.permissions.has('Administrator')) throw new Error('The bot needs the Administrator permission.');

  const delay = Number((config.settings && config.settings.delayMs) ?? 350);
  const mainColor = (config.style && config.style.mainColor) || '#1cb54d';
  const report = { deletedChannels: 0, deletedRoles: 0, createdRoles: 0, createdChannels: 0, messages: 0, warnings: [] };
  const state = await collectState(guild, invokingChannelId);

  // 1. usuwanie kanalow
  const pending = [];
  let n = 0;
  for (const ch of state.delChannels) {
    try {
      await ch.delete(REASON);
      report.deletedChannels += 1;
    } catch (e) {
      if (e.code === 50074) pending.push(ch); // kanal wymagany przez Community, usuniemy pozniej
      else report.warnings.push(`Could not delete channel "${ch.name}": ${describe(e)}`);
    }
    n += 1;
    await progress('1/6 Deleting channels', n, state.delChannels.length);
    await sleep(delay);
  }

  // 2. usuwanie rol
  n = 0;
  for (const role of state.delRoles) {
    try {
      await role.delete(REASON);
      report.deletedRoles += 1;
    } catch (e) {
      report.warnings.push(`Could not delete role "${role.name}": ${describe(e)}`);
    }
    n += 1;
    await progress('2/6 Deleting roles', n, state.delRoles.length);
    await sleep(delay);
  }
  if (state.keptRoles.length) {
    report.warnings.push(`Kept roles (other bots or above the bot role): ${state.keptRoles.map((r) => r.name).join(', ')}`);
  }

  // 3. tworzenie rol (pierwsza utworzona konczy najwyzej)
  const roleIds = new Map();
  n = 0;
  for (const r of plan.roles) {
    const role = await guild.roles.create({
      name: r.name,
      color: r.color,
      hoist: r.hoist,
      mentionable: false,
      permissions: r.permissions,
      reason: REASON,
    });
    roleIds.set(r.key, role.id);
    report.createdRoles += 1;
    n += 1;
    await progress('3/6 Creating roles', n, plan.roles.length);
    await sleep(delay);
  }

  // kolejnosc rol: tylko zamiana miejsc w obrebie ich wlasnych pozycji
  try {
    const fresh = await guild.roles.fetch();
    const created = plan.roles.map((r) => fresh.get(roleIds.get(r.key))).filter(Boolean);
    const slots = created.map((r) => r.position).sort((a, b) => b - a);
    if (created.some((r, i) => r.position !== slots[i])) {
      await guild.roles.setPositions(created.map((r, i) => ({ role: r.id, position: slots[i] })));
    }
  } catch (e) {
    report.warnings.push(`Could not fix role order: ${describe(e)}`);
  }

  const groups = { staff: [], gov: [], county: [], city: [], business: [], civilian: [] };
  for (const r of plan.roles) {
    const id = roleIds.get(r.key);
    if (r.group === 'staff' || r.group === 'technical') groups.staff.push(id);
    if (r.group === 'county' || r.group === 'city') {
      groups.gov.push(id);
      groups[r.group].push(id);
      groups.civilian.push(id);
    }
    if (r.group === 'business') {
      groups.business.push(id);
      groups.civilian.push(id);
    }
    if (r.group === 'citizen') groups.civilian.push(id);
  }
  const ctx = { everyoneId: guild.id, groups };

  // 4. tworzenie kategorii i kanalow
  const totalChannels = plan.categories.reduce((s, c) => s + 1 + c.channels.length, 0);
  const idByKey = {};
  const channelByKey = new Map();
  n = 0;
  for (const cat of plan.categories) {
    const category = await guild.channels.create({
      name: cat.name,
      type: ChannelType.GuildCategory,
      permissionOverwrites: buildOverwrites({ preset: cat.preset, writers: cat.writers, type: 'text' }, ctx),
      reason: REASON,
    });
    report.createdChannels += 1;
    n += 1;
    await progress('4/6 Creating channels', n, totalChannels);
    await sleep(delay);

    for (const ch of cat.channels) {
      const isVoice = ch.type === 'voice';
      const created = await guild.channels.create({
        name: ch.name,
        type: isVoice ? ChannelType.GuildVoice : ChannelType.GuildText,
        parent: category.id,
        topic: isVoice ? undefined : ch.topic || undefined,
        permissionOverwrites: buildOverwrites(ch, ctx),
        reason: REASON,
      });
      idByKey[ch.key] = created.id;
      channelByKey.set(ch.key, created);
      report.createdChannels += 1;
      n += 1;
      await progress('4/6 Creating channels', n, totalChannels);
      await sleep(delay);
    }
  }

  // 5. wiadomosci
  const withMessages = plan.categories.flatMap((c) => c.channels).filter((c) => c.messages.length);
  const totalMessages = withMessages.reduce((s, c) => s + c.messages.length, 0);
  n = 0;
  for (const ch of withMessages) {
    const target = channelByKey.get(ch.key);
    for (const msg of ch.messages) {
      try {
        await target.send(toPayload(msg, idByKey, mainColor));
        report.messages += 1;
      } catch (e) {
        report.warnings.push(`Could not send a message in "${ch.name}": ${describe(e)}`);
      }
      n += 1;
      await progress('5/6 Sending messages', n, totalMessages);
      await sleep(delay);
    }
  }

  // 6. Community: nowe kanaly regulaminu i aktualizacji, potem dokonczenie usuwania
  if (pending.length || guild.features.includes('COMMUNITY')) {
    if (guild.features.includes('COMMUNITY')) {
      try {
        if (idByKey.rules) await guild.setRulesChannel(idByKey.rules);
        if (idByKey.updates) await guild.setPublicUpdatesChannel(idByKey.updates);
      } catch (e) {
        report.warnings.push(`Could not set the Community rules/updates channels: ${describe(e)}`);
      }
    }
    n = 0;
    for (const ch of pending) {
      try {
        await ch.delete(REASON);
        report.deletedChannels += 1;
      } catch (e) {
        report.warnings.push(`Could not delete channel "${ch.name}": ${describe(e)}`);
      }
      n += 1;
      await progress('6/6 Finishing up', n, pending.length);
      await sleep(delay);
    }
  }

  // raport do kanalu staffu
  const summary = new EmbedBuilder()
    .setColor(mainColor)
    .setTitle('Setup finished')
    .setDescription(
      `Deleted: ${report.deletedChannels} channels, ${report.deletedRoles} roles\n` +
        `Created: ${report.createdRoles} roles, ${report.createdChannels} channels and categories\n` +
        `Messages sent: ${report.messages}`
    );
  if (report.warnings.length) {
    summary.addFields({ name: 'Warnings', value: report.warnings.join('\n').slice(0, 1000) });
  }
  const reportChannel = channelByKey.get('bot-commands') || channelByKey.get('staff-chat');
  if (reportChannel) {
    try {
      await reportChannel.send({ embeds: [summary] });
    } catch (e) {
      report.warnings.push(`Could not post the report: ${describe(e)}`);
    }
  }

  return { report, summary, idByKey };
}

module.exports = { previewReport, runSetup, buildOverwrites };
