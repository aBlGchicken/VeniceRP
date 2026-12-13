'use strict';

// Zamienia config.json na plan: lista rol i kategorii z kanalami (bez Discorda).
// Uzywane przez bota (setup.js) i przez walidator (validate.js).

const PRESETS = ['info', 'chat', 'readonly', 'gov', 'staff'];
const WRITER_GROUPS = ['gov', 'county', 'city', 'business', 'staff'];

function buildPlan(config) {
  const style = config.style || {};
  const hoist = style.hoistAllRoles !== false;
  const mainColor = style.mainColor || '#1cb54d';
  const roles = [];

  const add = (group, key, name, color, permissions) => {
    roles.push({
      key,
      group,
      name,
      color: color || mainColor,
      permissions: permissions || [],
      hoist,
    });
  };

  for (const r of config.roles.staff) add('staff', r.key, r.name, r.color, r.permissions);
  for (const r of config.roles.technical) add('technical', r.key, r.name, r.color, r.permissions);

  for (const level of ['county', 'city']) {
    for (const office of config.roles.offices.filter((o) => o.level === level)) {
      office.ranks.forEach((rank, i) => {
        add(level, `${office.key}:${i}`, `${office.tag} | ${rank}`, office.color, []);
      });
    }
  }

  for (const r of config.roles.business) add('business', r.key, r.name, r.color, r.permissions);
  const c = config.roles.citizen;
  add('citizen', c.key || 'citizen', c.name, c.color, c.permissions);

  const fmt = style.categoryFormat || '{name}';
  const prefix = style.channelPrefix || '';

  const categories = config.categories.map((cat) => ({
    name: fmt.replace('{name}', cat.name),
    rawName: cat.name,
    preset: cat.preset,
    writers: cat.writers || [],
    channels: cat.channels.map((ch) => ({
      key: ch.name,
      name: prefix + ch.name,
      type: ch.type === 'voice' ? 'voice' : 'text',
      topic: ch.topic || '',
      preset: ch.preset || cat.preset,
      writers: ch.writers || cat.writers || [],
      messages: ch.messages || [],
    })),
  }));

  return { roles, categories };
}

function validatePlan(plan) {
  const problems = [];
  let flags = null;
  try {
    flags = require('discord.js').PermissionFlagsBits;
  } catch (e) {
    // discord.js nie jest zainstalowany, pomijamy sprawdzanie nazw uprawnien
  }

  const roleNames = new Set();
  const roleKeys = new Set();
  for (const r of plan.roles) {
    if (!r.name || r.name.length > 100) problems.push(`Rola "${r.name}": nazwa pusta lub dluzsza niz 100 znakow.`);
    if (roleNames.has(r.name)) problems.push(`Rola "${r.name}" wystepuje wiecej niz raz.`);
    if (roleKeys.has(r.key)) problems.push(`Klucz roli "${r.key}" wystepuje wiecej niz raz.`);
    roleNames.add(r.name);
    roleKeys.add(r.key);
    if (!/^#[0-9a-fA-F]{6}$/.test(r.color)) problems.push(`Rola "${r.name}": zly kolor "${r.color}" (oczekiwany format #rrggbb).`);
    if (flags) {
      for (const p of r.permissions) {
        if (!(p in flags)) problems.push(`Rola "${r.name}": nieznane uprawnienie "${p}".`);
      }
    }
  }
  if (plan.roles.length > 240) problems.push(`Za duzo rol (${plan.roles.length}), limit Discorda to 250.`);

  const channelKeys = new Set();
  let channelCount = 0;
  for (const cat of plan.categories) {
    channelCount += 1;
    if (cat.name.length > 100) problems.push(`Kategoria "${cat.name}": nazwa dluzsza niz 100 znakow.`);
    if (!PRESETS.includes(cat.preset)) problems.push(`Kategoria "${cat.rawName}": nieznany preset "${cat.preset}".`);
    for (const w of cat.writers) {
      if (!WRITER_GROUPS.includes(w)) problems.push(`Kategoria "${cat.rawName}": nieznana grupa piszacych "${w}".`);
    }
    for (const ch of cat.channels) {
      channelCount += 1;
      if (!/^[a-z0-9-]+$/.test(ch.key)) problems.push(`Kanal "${ch.key}": dozwolone tylko male litery, cyfry i myslnik.`);
      if (ch.name.length > 100) problems.push(`Kanal "${ch.key}": nazwa dluzsza niz 100 znakow.`);
      if (channelKeys.has(ch.key)) problems.push(`Kanal "${ch.key}" wystepuje wiecej niz raz.`);
      channelKeys.add(ch.key);
      if (!PRESETS.includes(ch.preset)) problems.push(`Kanal "${ch.key}": nieznany preset "${ch.preset}".`);
      for (const w of ch.writers) {
        if (!WRITER_GROUPS.includes(w)) problems.push(`Kanal "${ch.key}": nieznana grupa piszacych "${w}".`);
      }
      if (ch.topic.length > 1024) problems.push(`Kanal "${ch.key}": opis (topic) dluzszy niz 1024 znaki.`);
    }
  }
  if (channelCount > 490) problems.push(`Za duzo kanalow i kategorii (${channelCount}), limit Discorda to 500.`);

  // Sprawdzenie odnosnikow {#kanal} w wiadomosciach
  const refs = (text) => [...String(text || '').matchAll(/\{#([a-z0-9-]+)\}/g)].map((m) => m[1]);
  for (const cat of plan.categories) {
    for (const ch of cat.channels) {
      for (const msg of ch.messages) {
        const texts = [msg.content, msg.description, msg.title, msg.footer];
        for (const f of msg.fields || []) texts.push(f.name, f.value);
        for (const t of texts) {
          for (const k of refs(t)) {
            if (!channelKeys.has(k)) problems.push(`Wiadomosc w "${ch.key}": odnosnik {#${k}} nie wskazuje istniejacego kanalu.`);
          }
        }
      }
    }
  }

  return problems;
}

function renderTree(plan) {
  const lines = [];
  lines.push('ROLES (od gory do dolu)');
  for (const r of plan.roles) lines.push(`  ${r.name}  ${r.color}`);
  lines.push('');
  lines.push('CHANNELS');
  for (const cat of plan.categories) {
    const w = cat.writers.length ? `, writers: ${cat.writers.join('+')}` : '';
    lines.push(`${cat.name}  [${cat.preset}${w}]`);
    for (const ch of cat.channels) {
      const cw = ch.writers.length ? `, writers: ${ch.writers.join('+')}` : '';
      const msgs = ch.messages.length ? `, messages: ${ch.messages.length}` : '';
      lines.push(`   ${ch.name}  [${ch.preset}${cw}${msgs}]`);
    }
  }
  return lines.join('\n');
}

module.exports = { buildPlan, validatePlan, renderTree, PRESETS, WRITER_GROUPS };
