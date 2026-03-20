const { Client, GatewayIntentBits, SlashCommandBuilder, REST, Routes, EmbedBuilder } = require('discord.js');

// ── CONFIG ────────────────────────────────────────────────────────────
const BOT_TOKEN      = 'MTQ4NDUwMzAxNTUzOTg3MTgwNA.GtFaSB.C4BGylD1q90-dWXjCsMWn-M90ARb_gj6nl4hhg';
const CLIENT_ID      = '1484503015539871804';
const GUILD_ID       = '1475393525087731756';
const RESULTS_CH     = '1475396582139625626';
const JSONBIN_URL    = 'https://api.jsonbin.io/v3/b/69b1a75fb7ec241ddc5e061c';
const JSONBIN_KEY    = '$2a$10$RvxtXiqPMhp6dWy3dgRLrOW6hJHGFIFnbrnB56SSR8nrOKXNpgDtS';

// Map Discord gamemode names → site gamemode keys
const GM_MAP = {
  'vanilla': 'vanilla', 'crystal': 'pot', 'crystal pvp': 'pot',
  'uhc': 'uhc', 'pot': 'pot', 'nethop': 'nethop', 'neth op': 'nethop',
  'smp': 'smp', 'sword': 'sword', 'axe': 'axe', 'mace': 'mace',
  'spear': 'mace', 'spear mace': 'mace',
};

// Map tier strings → site tier codes
const TIER_MAP = {
  'high tier 1':'HT1','high tier 2':'HT2','high tier 3':'HT3','high tier 4':'HT4','high tier 5':'HT5',
  'ht1':'HT1','ht2':'HT2','ht3':'HT3','ht4':'HT4','ht5':'HT5',
  'low tier 1':'LT1','low tier 2':'LT2','low tier 3':'LT3','low tier 4':'LT4','low tier 5':'LT5',
  'lt1':'LT1','lt2':'LT2','lt3':'LT3','lt4':'LT4','lt5':'LT5',
};

function parseTier(raw) {
  if (!raw) return null;
  const t = TIER_MAP[raw.toLowerCase().trim()];
  return t || null;
}

function parseGM(raw) {
  if (!raw) return null;
  return GM_MAP[raw.toLowerCase().trim()] || null;
}

function parseRegion(raw) {
  if (!raw) return 'NA';
  const r = raw.trim().toUpperCase();
  if (r.includes('NORTH') || r === 'NA') return 'NA';
  if (r.includes('EUROPE') || r === 'EU') return 'EU';
  if (r.includes('ASIA') || r === 'AS') return 'AS';
  if (r.includes('OCEANIA') || r === 'OC') return 'OC';
  return 'NA';
}

// ── JSONBIN helpers ───────────────────────────────────────────────────
async function loadDelta() {
  try {
    const res = await fetch(JSONBIN_URL + '/latest', {
      headers: { 'X-Master-Key': JSONBIN_KEY }
    });
    const j = await res.json();
    const d = j.record || j;
    if (d && d.savedAt) return d;
  } catch(e) { console.error('loadDelta error:', e.message); }
  return { added:[], deleted:[], edited:[], gmAdded:[], gmDeleted:[], tierPairs:[], manualOrder:[], savedAt:null };
}

async function saveDelta(delta) {
  delta.savedAt = new Date().toISOString();
  await fetch(JSONBIN_URL, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', 'X-Master-Key': JSONBIN_KEY, 'X-Bin-Versioning': 'false' },
    body: JSON.stringify(delta)
  });
}

async function addPlayerToSite(name, region, gm, tier) {
  const delta = await loadDelta();
  delta.added = delta.added || [];
  delta.edited = delta.edited || [];

  // Find existing player (case-insensitive)
  const existIdx = delta.added.findIndex(p => p.name.toLowerCase() === name.toLowerCase());
  const canon = existIdx >= 0 ? delta.added[existIdx].name : name;

  let player;
  if (existIdx >= 0) {
    player = { ...delta.added[existIdx] };
    player.gm = { ...player.gm, [gm]: tier };
  } else {
    // Check edited array too
    const editIdx = delta.edited.findIndex(p => p.name.toLowerCase() === name.toLowerCase());
    if (editIdx >= 0) {
      player = { ...delta.edited[editIdx] };
      player.gm = { ...player.gm, [gm]: tier };
      delta.edited[editIdx] = player;
      await saveDelta(delta);
      return player;
    }
    player = { name: canon, region, gm: { [gm]: tier }, pts: 0 };
    delta.added.push(player);
  }

  if (existIdx >= 0) delta.added[existIdx] = player;
  delta.deleted = (delta.deleted || []).filter(n => n.toLowerCase() !== canon.toLowerCase());

  await saveDelta(delta);
  return player;
}

// ── Discord bot ───────────────────────────────────────────────────────
const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent,
  ]
});

client.once('ready', async () => {
  console.log(`✅ Bot online as ${client.user.tag}`);

  // Register /results slash command
  const command = new SlashCommandBuilder()
    .setName('results')
    .setDescription('Add a player tier result to CTLtiers')
    .addStringOption(o => o.setName('ign').setDescription('Player IGN (Minecraft username)').setRequired(true))
    .addStringOption(o => o.setName('gamemode').setDescription('Gamemode (vanilla/uhc/pot/nethop/smp/sword/axe/mace)').setRequired(true)
      .addChoices(
        {name:'Vanilla', value:'vanilla'}, {name:'UHC', value:'uhc'},
        {name:'Crystal/Pot', value:'pot'}, {name:'NethOP', value:'nethop'},
        {name:'SMP', value:'smp'}, {name:'Sword', value:'sword'},
        {name:'Axe', value:'axe'}, {name:'Mace / Spear Mace', value:'mace'},
      ))
    .addStringOption(o => o.setName('tier').setDescription('Tier earned (HT1-HT5 or LT1-LT5)').setRequired(true)
      .addChoices(
        {name:'HT1 - High Tier 1', value:'HT1'}, {name:'HT2 - High Tier 2', value:'HT2'},
        {name:'HT3 - High Tier 3', value:'HT3'}, {name:'HT4 - High Tier 4', value:'HT4'},
        {name:'HT5 - High Tier 5', value:'HT5'},
        {name:'LT1 - Low Tier 1', value:'LT1'}, {name:'LT2 - Low Tier 2', value:'LT2'},
        {name:'LT3 - Low Tier 3', value:'LT3'}, {name:'LT4 - Low Tier 4', value:'LT4'},
        {name:'LT5 - Low Tier 5', value:'LT5'},
      ))
    .addStringOption(o => o.setName('region').setDescription('Region').setRequired(false)
      .addChoices(
        {name:'NA - North America', value:'NA'}, {name:'EU - Europe', value:'EU'},
        {name:'AS - Asia', value:'AS'}, {name:'OC - Oceania', value:'OC'},
      ));

  const rest = new REST({ version: '10' }).setToken(BOT_TOKEN);
  await rest.put(Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID), { body: [command.toJSON()] });
  console.log('✅ /results command registered');
});

// ── /results slash command ────────────────────────────────────────────
client.on('interactionCreate', async interaction => {
  if (!interaction.isChatInputCommand() || interaction.commandName !== 'results') return;

  await interaction.deferReply();

  const ign      = interaction.options.getString('ign');
  const gm       = interaction.options.getString('gamemode');
  const tier     = interaction.options.getString('tier');
  const region   = interaction.options.getString('region') || 'NA';

  try {
    const player = await addPlayerToSite(ign, region, gm, tier);
    const gmLabel = { vanilla:'Vanilla', uhc:'UHC', pot:'Crystal/Pot', nethop:'NethOP', smp:'SMP', sword:'Sword', axe:'Axe', mace:'Mace' }[gm] || gm;

    const embed = new EmbedBuilder()
      .setColor(0x3b82f6)
      .setTitle(`✅ ${ign} added to CTLtiers`)
      .addFields(
        { name: 'IGN',      value: ign,     inline: true },
        { name: 'Gamemode', value: gmLabel, inline: true },
        { name: 'Tier',     value: tier,    inline: true },
        { name: 'Region',   value: region,  inline: true },
      )
      .setThumbnail(`https://visage.surgeplay.com/bust/${ign}.png`)
      .setFooter({ text: 'CTLtiers • trpvp.club • synced globally' })
      .setTimestamp();

    await interaction.editReply({ embeds: [embed] });
    console.log(`✅ Added ${ign} → ${gm} ${tier}`);
  } catch(e) {
    console.error('Error:', e.message);
    await interaction.editReply(`❌ Error: ${e.message}`);
  }
});

// ── Auto-parse CrackedList results from #results channel ──────────────
client.on('messageCreate', async message => {
  if (message.channelId !== RESULTS_CH) return;
  if (message.author.id === client.user.id) return;

  // Parse CrackedList embeds (Format 1)
  for (const embed of message.embeds) {
    const fields = {};
    (embed.fields || []).forEach(f => { fields[f.name.toLowerCase().trim()] = f.value.trim(); });

    const ign      = fields['username'] || fields['ign'];
    const gmRaw    = fields['gamemode'];
    const tierRaw  = fields['rank earned'] || fields['tier earned'];
    const regionRaw = fields['region'];

    if (!ign || !gmRaw || !tierRaw) continue;

    const gm   = parseGM(gmRaw);
    const tier = parseTier(tierRaw);
    const region = parseRegion(regionRaw);

    if (!gm || !tier) {
      console.log(`⚠️ Could not parse: gm="${gmRaw}" tier="${tierRaw}"`);
      continue;
    }

    try {
      await addPlayerToSite(ign, region, gm, tier);
      console.log(`✅ Auto-synced ${ign} → ${gm} ${tier} (${region})`);
    } catch(e) {
      console.error(`❌ Auto-sync error for ${ign}:`, e.message);
    }
  }

  // Parse CTL Results plain text (Format 2)
  if (message.content.includes('Tier earned:') || message.content.includes('IGN:')) {
    const lines = message.content.split('\n');
    const data = {};
    lines.forEach(l => {
      const [k, ...v] = l.split(':');
      if (k && v.length) data[k.trim().toLowerCase()] = v.join(':').trim();
    });

    const ign    = data['ign'];
    const gm     = parseGM(data['gamemode']);
    const tier   = parseTier(data['tier earned']);
    const region = parseRegion(data['region']);

    if (ign && gm && tier) {
      try {
        await addPlayerToSite(ign, region, gm, tier);
        console.log(`✅ Auto-synced (text) ${ign} → ${gm} ${tier}`);
      } catch(e) {
        console.error(`❌ Text sync error:`, e.message);
      }
    }
  }
});

client.login(BOT_TOKEN);
