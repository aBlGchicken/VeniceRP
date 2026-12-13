'use strict';

// Sprawdza config.json bez laczenia sie z Discordem: npm run check
const config = require('./config.json');
const { buildPlan, validatePlan, renderTree } = require('./plan');

const plan = buildPlan(config);
const problems = validatePlan(plan);

console.log(renderTree(plan));
const channels = plan.categories.reduce((n, c) => n + c.channels.length, 0);
console.log(`\nRoles: ${plan.roles.length}, categories: ${plan.categories.length}, channels: ${channels}`);

if (problems.length) {
  console.error('\nPROBLEMS:\n' + problems.map((p) => '- ' + p).join('\n'));
  process.exit(1);
}
console.log('config.json is OK.');
