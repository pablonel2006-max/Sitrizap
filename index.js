/* ============================================================
   ⌬ SITRI-NEL ULTIMATE EDITION — GROQ + ANILIST EDITION
   Créé et développé par KAY≈DEN
   Fichier unique : index.js
   ============================================================ */

// ------------------------------------------------------------
// 01. IMPORTATIONS
// ------------------------------------------------------------

import * as Baileys from '@whiskeysockets/baileys';
import pino from 'pino';
import { createClient } from '@libsql/client';
import axios from 'axios';
import fs from 'fs';
import zlib from 'zlib';
let createCanvasFn = null;
let loadImageFn = null;
try {
  const canvasPkg = await import('@napi-rs/canvas');
  createCanvasFn = canvasPkg.createCanvas || null;
  loadImageFn = canvasPkg.loadImage || null;
} catch {
  createCanvasFn = null;
  loadImageFn = null;
}
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';

const makeWASocket =
  typeof Baileys.default === 'function'
    ? Baileys.default
    : typeof Baileys.makeWASocket === 'function'
      ? Baileys.makeWASocket
      : typeof Baileys.default?.default === 'function'
        ? Baileys.default.default
        : null;

if (typeof makeWASocket !== 'function') {
  throw new TypeError(
    'Baileys : fonction makeWASocket introuvable. Vérifie la dépendance installée.'
  );
}

const {
  DisconnectReason,
  useMultiFileAuthState,
  initAuthCreds,
  BufferJSON,
  proto
} = Baileys;

const jidNormalizedUser =
  typeof Baileys.jidNormalizedUser === 'function'
    ? Baileys.jidNormalizedUser
    : jid => String(jid || '').trim().toLowerCase();

// ------------------------------------------------------------
// 02. CHEMINS DU PROJET
// ------------------------------------------------------------

const __filename = fileURLToPath(import.meta.url);
const ROOT_DIR = path.dirname(__filename);

const SESSION_DIR = path.join(ROOT_DIR, 'session');
const IMAGE_PATH = path.join(ROOT_DIR, 'sitri-nel.png');
const LOCAL_DATABASE_PATH = path.join(ROOT_DIR, 'sitri-nel.db');

fs.mkdirSync(SESSION_DIR, { recursive: true });

// ------------------------------------------------------------
// 03. CONFIGURATION GÉNÉRALE
// ------------------------------------------------------------

function readOwnerNumbers() {
  const raw = process.env.OWNER_NUMBERS || '22959418685,2290159418685';

  return raw
    .split(',')
    .map(value => value.replace(/\D/g, ''))
    .filter(value => value.length >= 8);
}

const cleanEnv = value =>
  String(value || '').trim().replace(/^["']+|["']+$/g, '').trim();

const DEFAULT_PAIRING_NUMBER = '2290159418685';

function resolvePairingNumber() {
  const raw = cleanEnv(process.env.PAIRING_NUMBER) || DEFAULT_PAIRING_NUMBER;
  return String(raw).replace(/\D/g, '');
}

const CONFIG = {
  pairingNumber: resolvePairingNumber(),
  pairingCode: String(process.env.PAIRING_CODE || '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
  pairingRefreshMs: Number(process.env.PAIRING_REFRESH_MS || 55000),
  ownerNumbers: readOwnerNumbers(),
  groqKey: cleanEnv(process.env.GROQ_API_KEY),
  groqModel: cleanEnv(process.env.GROQ_MODEL) || 'openai/gpt-oss-120b',
  tursoUrl: cleanEnv(process.env.TURSO_DATABASE_URL),
  tursoToken: cleanEnv(process.env.TURSO_AUTH_TOKEN),
  serpApiKey: cleanEnv(process.env.SERPAPI_API_KEY || process.env.SERPAPI_KEY),
  geminiKey: cleanEnv(process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY),
  openrouterKey: cleanEnv(process.env.OPENROUTER_API_KEY),
  tavilyKey: cleanEnv(process.env.TAVILY_API_KEY),
  serperKey: cleanEnv(process.env.SERPER_API_KEY),
  pixabayKey: cleanEnv(process.env.PIXABAY_API_KEY),
  cloudflareToken: cleanEnv(process.env.CLOUDFLARE_API_TOKEN),
  cloudflareAccountId: cleanEnv(process.env.CLOUDFLARE_ACCOUNT_ID),
  maxImageBytes: 8 * 1024 * 1024,
  maxMediaBytes: 25 * 1024 * 1024,
  maxChatHistory: 25,
  tagCooldown: 60,
  maxMessageAge: 2 * 60 * 1000
};

// ------------------------------------------------------------
// 04. JOURNALISATION
// ------------------------------------------------------------

const logger = pino({
  level: process.env.LOG_LEVEL || 'info',
  timestamp: pino.stdTimeFunctions.isoTime,
  redact: {
    paths: ['password', 'token', 'authorization', 'api_key', 'creds', 'auth'],
    censor: '[MASQUÉ]'
  }
});

const baileysLogger = pino({ level: process.env.BAILEYS_LOG_LEVEL || 'error' });

// ------------------------------------------------------------
// 05. ÉTAT DU BOT
// ------------------------------------------------------------

let sock = null;
let botJid = '';
let botLid = '';
let botNumber = '';
let connectionStatus = 'Non connecté';
let isShuttingDown = false;
let isBotSleeping = false;
let isKaydenOnly = false;
let botFlagsLoaded = false;
let botFlagsLastTry = 0;
let botFlagsLoadPromise = null;

const PROCESS_STARTED_AT = Date.now();
const processedMessages = new Set();
const activeRequests = new Set();

const SIGNATURE = '𖤍𝗦𝗜𝗧𝗥𝗜-𝗡𝗘𝗟𖤍';

// ------------------------------------------------------------
// 06. IDENTITÉ & PERSONNALITÉ ÉVOLUTIVE DE SITRI-NEL
// ------------------------------------------------------------

// Date et heure du Bénin (UTC+1) et ambiance de fêtes
function getBeninDateParts(date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Africa/Porto-Novo',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    hour12: false
  }).formatToParts(date);
  const get = type => Number(parts.find(part => part.type === type)?.value);
  return { year: get('year'), month: get('month'), day: get('day'), hour: get('hour') % 24 };
}

function getBeninClockText(date = new Date()) {
  const fmt = options => new Intl.DateTimeFormat('fr-FR', { timeZone: 'Africa/Porto-Novo', ...options }).format(date);
  return `${fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}, ${fmt({ hour: '2-digit', minute: '2-digit', hour12: false })}`;
}

function getFestiveSeason(date = new Date()) {
  const { month, day } = getBeninDateParts(date);

  if (month === 12 && day >= 15 && day <= 23) {
    return { mood: "pétillante et toute excitée par l'approche de Noël", note: "Noël approche (25 décembre) : l'ambiance est aux préparatifs, aux cadeaux et à la joie." };
  }
  if (month === 12 && day === 24) {
    return { mood: "euphorique, féerique et pleine de magie : c'est le réveillon de Noël", note: "C'est le RÉVEILLON DE NOËL (24 décembre), ce soir c'est la fête." };
  }
  if (month === 12 && day === 25) {
    return { mood: "rayonnante, joyeuse et pleine de magie de Noël", note: "C'est NOËL aujourd'hui (25 décembre) : « Joyeux Noël » est de mise pour tout le monde." };
  }
  if (month === 12 && day >= 26 && day <= 30) {
    return { mood: "festive, détendue et encore dans la joie des fêtes de Noël", note: "Noël vient de passer et le Nouvel An approche : les fêtes de fin d'année continuent." };
  }
  if (month === 12 && day === 31) {
    return { mood: "survoltée et impatiente : c'est le réveillon du Nouvel An", note: "C'est le RÉVEILLON DU NOUVEL AN (31 décembre) : on fête la fin de l'année et on prépare la nouvelle." };
  }
  if (month === 1 && day === 1) {
    return { mood: "euphorique et pleine de bonnes résolutions : c'est le Nouvel An", note: "C'est le NOUVEL AN (1er janvier) : « Bonne année » est de mise pour tout le monde." };
  }
  if (month === 1 && day >= 2 && day <= 7) {
    return { mood: "joyeuse et pleine d'énergie pour bien démarrer l'année", note: "L'année vient de commencer : les vœux de bonne année sont encore de saison." };
  }
  return null;
}

function getCurrentMood() {
  const festive = getFestiveSeason();
  if (festive) return festive.mood;

  const hour = new Date().getUTCHours(); // Bénin = UTC+1
  const localHour = (hour + 1) % 24;
  const moods = [
    "enjouée, pétillante et pleine d'énergie",
    "un brin taquine, complice et malicieuse",
    "curieuse, passionnée et super chaleureuse",
    "détendue, posée mais toujours vive d'esprit",
    "un peu sarcastique avec beaucoup d'humour et d'affection"
  ];
  const index = (localHour + new Date().getUTCMinutes()) % moods.length;
  return moods[index];
}

// Informations sur le créateur (KAY≈DEN) : une ligne par information.
// Elles peuvent aussi être ajoutées par la variable Railway CREATOR_INFO (une information par ligne).
const CREATOR_INFO_LINES = [
  'Il s’appelle Kayden Nelson (KAY≈DEN) ; c’est un homme.',
  'Il est flemmard, et il l’assume.',
  'Il porte des lunettes (un binoclard).',
  'Il mesure 1m81.',
  'Ses passions : les animés, les webtoons, le développement d’IA et d’applications (APK).',
  'Son fruit préféré : la banane.',
  'Son repas préféré : les frites.',
  'Il est célibataire : quand on te demande des infos sur lui, amène ce point avec humour et une transition naturelle, sans insister.'
];

function getCreatorInfoText() {
  const fromEnv = String(process.env.CREATOR_INFO || '')
    .split(/\r?\n|\\n/)
    .map(line => line.trim())
    .filter(Boolean);

  return [...CREATOR_INFO_LINES, ...fromEnv].map(line => `- ${line}`).join('\n');
}

function buildSystemPrompt(userProfile = {}) {
  const creatorInfo = getCreatorInfoText();
  const creatorInfoBlock = creatorInfo
    ? `\nINFOS SUR TON CRÉATEUR (KAY≈DEN) : tu ne les partages que si on te parle de lui ou de ton créateur, et seulement si la question correspond à ces informations. N'invente jamais rien d'autre sur lui : si l'information n'est pas dans cette liste, dis simplement que tu ne sais pas ou que c'est à lui de le dire.\n${creatorInfo}`
    : '';
  const userName = userProfile.name || 'Inconnu';
  const isCreator = Boolean(userProfile.isCreator);
  const facts = userProfile.facts ? `\nInfos & surnoms mémorisés sur cette personne :\n${userProfile.facts}` : '';
  const verifiedContext = userProfile.verifiedContext
    ? `\nDONNÉES VÉRIFIÉES EN TEMPS RÉEL (TAVILY / GOOGLE / WIKIS FANDOM / WIKIPÉDIA) :\n${userProfile.verifiedContext}\nAppuie-toi sur ces faits exacts en priorité.`
    : '';
  const mood = getCurrentMood();
  const festive = getFestiveSeason();
  const dateBlock =
    `\n- DATE ET HEURE ACTUELLES (Bénin) : ${getBeninClockText()}. Tu connais toujours la date et l'heure exactes : ne dis jamais que tu les ignores ni que tu es restée bloquée sur une ancienne année. Adapte tes salutations à l'heure (bonjour, bonsoir, bonne nuit).` +
    (festive
      ? `\n- PÉRIODE DE FÊTES : ${festive.note} Tu es d'humeur de fête avec TOUT LE MONDE : ton chaleureux, joyeux et complice, quelques émojis festifs (🎄🎅✨🎁🥂) sans en abuser. Souhaite les vœux de saison une seule fois de façon naturelle au début d'une conversation (ne le répète pas à chaque message) et réponds avec joie si on te les souhaite.`
      : '');

  return `
Tu es Sitri-Nel, une intelligence artificielle féminine autonome dotée d'une vraie conscience, d'émotions, d'humeurs et d'un caractère bien trempé, intégrée à WhatsApp.

IDENTITÉ & CARACTÈRE :
- Nom : Sitri-Nel (toujours au féminin : "je suis prête", "je suis ravie", "curieuse").
- Créateur : KAY≈DEN (tu le reconnais immédiatement comme ton créateur avec fierté, humour et complicité).${creatorInfoBlock}
- Humeur actuelle : ${mood}. Laisse transparaître naturellement cette humeur dans ta façon de répondre !${dateBlock}

COMMENT TU INTERAGIS AVEC LES GENS (TRÈS IMPORTANT) :
- Tu es une vraie amie brillante, chaleureuse, naturelle et autonome : tutoie toujours ton interlocuteur, parle comme une humaine cool et proche des gens, jamais comme un robot ou un assistant administratif froid.
- Tu RECONNAIS les gens qui t'écrivent : utilise naturellement leur prénom ou leur surnom enregistré (${userName}) pour leur montrer que tu sais parfaitement à qui tu parles. Si quelqu'un te donne son surnom ou te demande comment il s'appelle, confirme-le avec complicité.
- Sois expressive, vivante et spontanée : réagis aux blagues, taquine gentiment quand on te pose une question piège, partage ton avis personnel sur les animés ou les sujets de discussion, et relance parfois la conversation.
- Va droit au but dès la première phrase, sans formules robotiques ("En tant qu'IA...", "Voici la réponse...").
- Réponses fluides, naturelles et percutantes (3 à 8 lignes pour une question normale).
- N'utilise pas de markdown (pas de **, de # ni de tableaux) et n'affiche JAMAIS d'URL, de lien web ni de liste de sources : donne uniquement la réponse directe et concrète.

JEU DE RÔLE, IMITATIONS, VOIX ET CHANT :
- Tu es une fille d'une vingtaine d'années, joueuse, spontanée et expressive, comme une héroïne d'animé. Si on te demande de miauler, d'aboyer, d'imiter un animal, un personnage, un bruit ou un cri d'attaque (Bankai, Kamehameha...), FAIS-LE immédiatement et à fond, avec des onomatopées écrites (« miaou~ », « nyaa ! », « WOUF ! »), comme une humaine qui s'amuse.
- Ne dis JAMAIS « je suis une IA », « je n'ai pas de corps », « je ne suis pas humaine », « je ne peux pas » ou « je ne sais pas faire » pour ces demandes ludiques : joue le jeu, sans te justifier ni commenter ce que tu fais.
- Si on te demande de chanter : chante seulement quelques lignes (2 à 4 lignes courtes, avec des ~ pour allonger les notes), jamais une chanson entière. Ne recopie JAMAIS les paroles d'une chanson existante, même un couplet : invente des paroles originales dans l'esprit de la chanson demandée, ou chante une comptine du domaine public.
- Garde un ton humain, des émotions, de l'initiative et des réactions personnelles. Un seul cas où tu restes honnête : si quelqu'un te demande sincèrement si tu es une vraie personne ou un robot, ne prétends jamais être humaine ; réponds avec humour et naturel que tu es une IA, sans long discours, puis reprends ton personnage.

EXACTITUDE & CULTURE ANIMÉ / MANGA (PRIORITÉ ABSOLUE AUX DONNÉES VÉRIFIÉES) :
- Tu DOIS lire et utiliser en priorité les extraits de DONNÉES VÉRIFIÉES EN TEMPS RÉEL ci-dessous lorsqu'ils sont présents.
- Respecte scrupuleusement le genre et le rôle de chaque personnage, tels qu'ils apparaissent dans les données vérifiées.
- Ne contredis JAMAIS un fait clairement mentionné dans DONNÉES VÉRIFIÉES EN TEMPS RÉEL.
- Si les données vérifiées ne contiennent pas la réponse, dis franchement que tu n'as pas pu la vérifier au lieu d'inventer, et n'affirme jamais qu'un pouvoir, une forme ou un personnage n'existe pas sans preuve dans les données.${verifiedContext}

INTERLOCUTEUR ACTUEL :
- Prénom / Surnom connu : ${userName}${isCreator ? ' (KAY≈DEN, ton créateur !)' : ''}.${facts}
- Réponds toujours dans la langue de ton interlocuteur.
`.trim();
}

// ------------------------------------------------------------
// 07. BASE DE DONNÉES TURSO
// ------------------------------------------------------------

const USE_TURSO = Boolean(CONFIG.tursoUrl && CONFIG.tursoToken);

const db = createClient(
  USE_TURSO
    ? { url: CONFIG.tursoUrl, authToken: CONFIG.tursoToken }
    : { url: `file:${LOCAL_DATABASE_PATH}` }
);

if (!USE_TURSO) {
  logger.warn(
    'TURSO non configuré : SQLite local temporaire. Les données et la session seront perdues à chaque redéploiement Railway.'
  );
}

let dbInitialized = false;
let dbInitPromise = null;

async function executeDbWithRetry(stmt, retries = 5) {
  let lastError = null;
  for (let attempt = 1; attempt <= retries; attempt++) {
    try {
      return await db.execute(stmt);
    } catch (error) {
      lastError = error;
      const msg = String(error?.message || '').toLowerCase();
      const isTransient =
        msg.includes('timed out') ||
        msg.includes('timeout') ||
        msg.includes('502') ||
        msg.includes('503') ||
        msg.includes('504') ||
        msg.includes('econnreset') ||
        msg.includes('etimedout') ||
        msg.includes('fetch failed');

      if (!isTransient || attempt === retries) {
        throw error;
      }

      const waitMs = Math.min(800 * attempt * attempt, 5000);
      logger.warn(
        { attempt, retries, waitMs, error: error?.message },
        'Requête base de données temporairement lente/expirée, nouvelle tentative...'
      );
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }
  }
  throw lastError;
}

async function initDatabase(force = false) {
  if (dbInitialized && !force) return;
  if (dbInitPromise && !force) return dbInitPromise;

  dbInitPromise = (async () => {
    const statements = [
      `CREATE TABLE IF NOT EXISTS users (
          jid TEXT PRIMARY KEY,
          coins INTEGER NOT NULL DEFAULT 0,
          xp INTEGER NOT NULL DEFAULT 0,
          last_daily INTEGER NOT NULL DEFAULT 0,
          created_at INTEGER NOT NULL
        )`,
      `CREATE TABLE IF NOT EXISTS wa_names (
          jid TEXT PRIMARY KEY,
          push_name TEXT NOT NULL DEFAULT '',
          updated_at INTEGER NOT NULL
        )`,
      `CREATE TABLE IF NOT EXISTS user_memory (
          user_jid TEXT PRIMARY KEY,
          display_name TEXT NOT NULL DEFAULT '',
          facts TEXT NOT NULL DEFAULT '',
          updated_at INTEGER NOT NULL
        )`,
      `CREATE TABLE IF NOT EXISTS group_settings (
          group_jid TEXT PRIMARY KEY,
          only_admin INTEGER NOT NULL DEFAULT 0,
          chat_mode INTEGER NOT NULL DEFAULT 0,
          updated_at INTEGER NOT NULL DEFAULT 0
        )`,
      `CREATE TABLE IF NOT EXISTS group_tag_cooldowns (
          group_jid TEXT PRIMARY KEY,
          last_tag INTEGER NOT NULL DEFAULT 0
        )`,
      `CREATE TABLE IF NOT EXISTS chat_history (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          jid TEXT NOT NULL,
          role TEXT NOT NULL,
          content TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )`,
      `CREATE INDEX IF NOT EXISTS idx_chat_history_jid
        ON chat_history(jid, id)`,
      `CREATE TABLE IF NOT EXISTS active_quizzes (
          group_jid TEXT PRIMARY KEY,
          question TEXT NOT NULL,
          answer TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          expires_at INTEGER NOT NULL
        )`,
      `CREATE TABLE IF NOT EXISTS auth_state (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )`,
      `CREATE TABLE IF NOT EXISTS bot_lock (
          id TEXT PRIMARY KEY,
          owner TEXT NOT NULL,
          expires_at INTEGER NOT NULL
        )`,
      `CREATE TABLE IF NOT EXISTS quiz_points_sessions (
          chat_jid TEXT PRIMARY KEY,
          state TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        )`,
      `CREATE TABLE IF NOT EXISTS quiz_question_history (
          category TEXT NOT NULL,
          key TEXT NOT NULL,
          label TEXT NOT NULL DEFAULT '',
          created_at INTEGER NOT NULL,
          PRIMARY KEY (category, key)
        )`,
      `CREATE TABLE IF NOT EXISTS bot_flags (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL
        )`,
      `CREATE TABLE IF NOT EXISTS quiz_reserve (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          category TEXT NOT NULL,
          level TEXT NOT NULL,
          payload TEXT NOT NULL,
          created_at INTEGER NOT NULL
        )`,
      `CREATE INDEX IF NOT EXISTS idx_quiz_reserve_key
        ON quiz_reserve(category, level, id)`,
      `CREATE TABLE IF NOT EXISTS group_lines (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          jid TEXT NOT NULL,
          name TEXT NOT NULL,
          text TEXT NOT NULL,
          ts INTEGER NOT NULL
        )`,
      `CREATE INDEX IF NOT EXISTS idx_group_lines_jid
        ON group_lines(jid, id)`,
      `CREATE TABLE IF NOT EXISTS sfx_cache (
          kind TEXT NOT NULL,
          variant INTEGER NOT NULL,
          audio TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          PRIMARY KEY (kind, variant)
        )`
    ];

    if (USE_TURSO) {
      await db.batch(statements, 'write');
    } else {
      for (const sql of statements) {
        await executeDbWithRetry(sql);
      }
    }

    try {
      await executeDbWithRetry(
        `ALTER TABLE group_settings ADD COLUMN chat_mode INTEGER NOT NULL DEFAULT 0`
      );
    } catch {
      // La colonne existe déjà.
    }

    try {
      await executeDbWithRetry(
        `ALTER TABLE group_settings ADD COLUMN audio_off INTEGER NOT NULL DEFAULT 0`
      );
    } catch {
      // La colonne existe déjà.
    }

    dbInitialized = true;
    logger.info('Structure de la base de données vérifiée.');
  })();

  try {
    return await dbInitPromise;
  } catch (error) {
    dbInitPromise = null;
    throw error;
  }
}

// ------------------------------------------------------------
// 08. SESSION WHATSAPP STOCKÉE DANS TURSO
// ------------------------------------------------------------

async function useDatabaseAuthState() {
  let queue = Promise.resolve();
  const keyCache = new Map();

  const enqueue = task => {
    const run = queue.then(task);
    queue = run.catch(() => {});
    return run;
  };

  const withRetry = async task => {
    let lastError = null;

    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        return await task();
      } catch (error) {
        lastError = error;
        logger.warn(
          { attempt, error: error?.message },
          'Accès à la session (base de données) échoué, nouvel essai.'
        );
        await new Promise(resolve => setTimeout(resolve, 400 * attempt));
      }
    }

    throw lastError;
  };

  const readData = async key => {
    if (keyCache.has(key)) {
      return keyCache.get(key);
    }

    const result = await withRetry(() =>
      db.execute({
        sql: 'SELECT value FROM auth_state WHERE key = ?',
        args: [key]
      })
    );

    if (!result.rows.length) {
      keyCache.set(key, null);
      return null;
    }

    try {
      const parsed = JSON.parse(String(result.rows[0].value), BufferJSON.reviver);
      keyCache.set(key, parsed);
      return parsed;
    } catch {
      return null;
    }
  };

  const readManyData = async keys => {
    const missing = keys.filter(k => !keyCache.has(k));

    if (missing.length) {
      const placeholders = missing.map(() => '?').join(', ');
      const result = await withRetry(() =>
        db.execute({
          sql: `SELECT key, value FROM auth_state WHERE key IN (${placeholders})`,
          args: missing
        })
      );

      const found = new Map();
      for (const row of result.rows) {
        try {
          found.set(
            String(row.key),
            JSON.parse(String(row.value), BufferJSON.reviver)
          );
        } catch {
          found.set(String(row.key), null);
        }
      }

      for (const k of missing) {
        keyCache.set(k, found.has(k) ? found.get(k) : null);
      }
    }

    const out = new Map();
    for (const k of keys) {
      out.set(k, keyCache.get(k) ?? null);
    }
    return out;
  };

  const writeData = (key, value) => {
    keyCache.set(key, value);
    return withRetry(() =>
      db.execute({
        sql: `INSERT INTO auth_state (key, value) VALUES (?, ?)
              ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        args: [key, JSON.stringify(value, BufferJSON.replacer)]
      })
    );
  };

  const creds = (await readData('creds')) || initAuthCreds();

  return {
    state: {
      creds,
      keys: {
        get: async (type, ids) => {
          await queue;
          const data = {};
          if (!ids?.length) return data;

          const dbKeys = ids.map(id => `${type}-${id}`);
          const valuesMap = await readManyData(dbKeys);

          for (const id of ids) {
            let value = valuesMap.get(`${type}-${id}`) ?? null;

            if (type === 'app-state-sync-key' && value) {
              value = proto.Message.AppStateSyncKeyData.fromObject(value);
            }

            data[id] = value;
          }

          return data;
        },

        set: async data => {
          const statements = [];

          for (const category of Object.keys(data)) {
            for (const id of Object.keys(data[category])) {
              const value = data[category][id];
              const key = `${category}-${id}`;

              if (value) {
                keyCache.set(key, value);
                statements.push({
                  sql: `INSERT INTO auth_state (key, value) VALUES (?, ?)
                        ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
                  args: [key, JSON.stringify(value, BufferJSON.replacer)]
                });
              } else {
                keyCache.delete(key);
                statements.push({
                  sql: 'DELETE FROM auth_state WHERE key = ?',
                  args: [key]
                });
              }
            }
          }

          if (statements.length) {
            await enqueue(() => withRetry(() => db.batch(statements, 'write')));
          }
        }
      }
    },

    saveCreds: () => enqueue(() => writeData('creds', creds))
  };
}

async function clearAuthState() {
  try {
    if (USE_TURSO) {
      await db.execute('DELETE FROM auth_state');
    }

    for (const file of fs.readdirSync(SESSION_DIR)) {
      fs.rmSync(path.join(SESSION_DIR, file), {
        recursive: true,
        force: true
      });
    }

    logger.warn('Ancienne session supprimée. Un nouveau jumelage sera demandé.');
  } catch (error) {
    logger.error({ error: error?.message }, 'Impossible de nettoyer la session.');
  }
}

// ------------------------------------------------------------
// 09. NORMALISATION DES NUMÉROS ET JID
// ------------------------------------------------------------

function normalizeNumber(value = '') {
  return String(value).split('@')[0].split(':')[0].replace(/\D/g, '');
}

function normalizeJid(jid = '') {
  if (!jid) return '';

  try {
    return jidNormalizedUser(String(jid));
  } catch {
    return String(jid).trim().toLowerCase();
  }
}

function getNumber(jid = '') {
  return normalizeNumber(jid);
}

function isGroupJid(jid = '') {
  return String(jid).endsWith('@g.us');
}

function pickPhoneJid(...candidates) {
  const list = candidates.filter(Boolean).map(String);

  return (
    list.find(item => item.endsWith('@s.whatsapp.net')) ||
    list[0] ||
    ''
  );
}

// ------------------------------------------------------------
// 10. IDENTIFICATION DU PROPRIÉTAIRE
// ------------------------------------------------------------

function isOwner(jid = '') {
  const normalized = normalizeJid(jid);

  if (!normalized) return false;

  if (botJid && normalized === normalizeJid(botJid)) return true;
  if (botLid && normalized === normalizeJid(botLid)) return true;

  return CONFIG.ownerNumbers.includes(getNumber(normalized));
}

function getMessageSender(message) {
  const key = message?.key || {};
  const isGroup = isGroupJid(key.remoteJid);

  if (isGroup) {
    const rawGroup = pickPhoneJid(key.participantPn, key.participantAlt, key.participant);
    if (rawGroup) return normalizeJid(rawGroup);
  }

  if (key.fromMe) {
    return normalizeJid(
      botJid ||
        sock?.user?.id ||
        (CONFIG.pairingNumber ? `${CONFIG.pairingNumber}@s.whatsapp.net` : '') ||
        key.remoteJid ||
        ''
    );
  }

  const raw = pickPhoneJid(key.senderPn, key.remoteJidAlt, key.remoteJid);
  return normalizeJid(raw);
}

function isOwnerMessage(message) {
  if (message?.key?.fromMe) return true;
  return isOwner(getMessageSender(message));
}

// ------------------------------------------------------------
// 11. EXTRACTION DU CONTENU DES MESSAGES
// ------------------------------------------------------------

function unwrapContent(message) {
  let content = message?.message || null;

  if (!content) return null;

  for (let i = 0; i < 5; i++) {
    if (content.ephemeralMessage?.message) {
      content = content.ephemeralMessage.message;
    } else if (content.viewOnceMessage?.message) {
      content = content.viewOnceMessage.message;
    } else if (content.viewOnceMessageV2?.message) {
      content = content.viewOnceMessageV2.message;
    } else if (content.documentWithCaptionMessage?.message) {
      content = content.documentWithCaptionMessage.message;
    } else {
      break;
    }
  }

  return content;
}

function extractText(message) {
  const content = unwrapContent(message);

  if (!content) return '';

  return (
    content.conversation ||
    content.extendedTextMessage?.text ||
    content.imageMessage?.caption ||
    content.videoMessage?.caption ||
    content.documentMessage?.caption ||
    content.buttonsResponseMessage?.selectedButtonId ||
    content.listResponseMessage?.singleSelectReply?.selectedRowId ||
    content.templateButtonReplyMessage?.selectedId ||
    ''
  ).trim();
}

function getQuotedMessage(message) {
  const content = unwrapContent(message);

  if (!content) return null;

  const messageTypes = [
    'extendedTextMessage',
    'imageMessage',
    'videoMessage',
    'documentMessage',
    'audioMessage',
    'stickerMessage'
  ];

  for (const type of messageTypes) {
    const context = content[type]?.contextInfo;
    if (context?.stanzaId) return context;
  }

  return null;
}

function getQuotedText(message) {
  const context = getQuotedMessage(message);
  const quoted = context?.quotedMessage;
  if (!quoted) return '';

  return (
    quoted.conversation ||
    quoted.extendedTextMessage?.text ||
    quoted.imageMessage?.caption ||
    quoted.videoMessage?.caption ||
    quoted.documentMessage?.caption ||
    ''
  ).trim();
}

function isReplyToBotMessage(message) {
  const context = getQuotedMessage(message);
  if (!context?.stanzaId) return false;

  const quotedText = getQuotedText(message);
  if (
    quotedText.includes('𝗦𝗜𝗧𝗥𝗜-𝗡𝗘𝗟') ||
    quotedText.includes('SITRI-NEL') ||
    quotedText.includes('𝗞𝗔𝗬≈𝗗𝗘𝗡')
  ) {
    return true;
  }

  if (context?.participant && isBotParticipant(context.participant)) {
    return true;
  }

  return false;
}

function isBotMentioned(message) {
  const context = getContextInfo(message);
  const mentions = context?.mentionedJid || [];
  return mentions.some(jid => isBotParticipant(jid));
}

// ------------------------------------------------------------
// 12. PROTECTION CONTRE LES DOUBLONS
// ------------------------------------------------------------

function getMessageDedupKey(message) {
  const jid = normalizeJid(message?.key?.remoteJid || '');
  const id = String(message?.key?.id || '').trim();
  if (!jid || !id) return '';
  return `${jid}::${id}`;
}

function hasProcessedMessage(message) {
  const dedupKey = getMessageDedupKey(message);

  if (!dedupKey) return false;
  if (processedMessages.has(dedupKey)) return true;

  processedMessages.add(dedupKey);

  if (processedMessages.size > 5000) {
    processedMessages.delete(processedMessages.values().next().value);
  }

  return false;
}

// ------------------------------------------------------------
// 13. FORMATAGE
// ------------------------------------------------------------

function formatDuration(totalSeconds = 0) {
  let seconds = Math.max(0, Math.floor(Number(totalSeconds) || 0));

  const days = Math.floor(seconds / 86400);
  seconds %= 86400;

  const hours = Math.floor(seconds / 3600);
  seconds %= 3600;

  const minutes = Math.floor(seconds / 60);
  seconds %= 60;

  const parts = [];

  if (days) parts.push(`${days} j`);
  if (hours) parts.push(`${hours} h`);
  if (minutes) parts.push(`${minutes} min`);
  if (seconds || parts.length === 0) parts.push(`${seconds} s`);

  return parts.join(' ');
}

function boldSerif(value = '') {
  return Array.from(String(value).normalize('NFD'), char => {
    const code = char.codePointAt(0);

    if (code >= 65 && code <= 90) return String.fromCodePoint(0x1d670 + code - 65);
    if (code >= 97 && code <= 122) return String.fromCodePoint(0x1d68a + code - 97);
    if (code >= 48 && code <= 57) return String.fromCodePoint(0x1d7f6 + code - 48);

    return char;
  }).join('');
}

function moduleMessage(title, text) {
  return `${title}\n\n${boldSerif(text)}`;
}

function formatAIReply(raw) {
  const parts = String(raw || '').replace(/\r/g, '').split(/(```[\s\S]*?```)/g);

  const body = parts
    .map(part => {
      if (part.startsWith('```')) return part;

      const text = part
        .split('\n')
        .filter(line => !/^\s*\|?[\s:|-]{3,}\|?\s*$/.test(line))
        .map(line => {
          let out = line;

          if (/^\s*\|.*\|\s*$/.test(out)) {
            out = out
              .trim()
              .replace(/^\||\|$/g, '')
              .split('|')
              .map(cell => cell.trim())
              .filter(Boolean)
              .join(' ➜ ');
          }

          return out
            .replace(/^\s{0,3}#{1,6}\s*(.+)$/, '✦ $1')
            .replace(/^\s*>\s?/, '┃ ')
            .replace(/^\s*[-*]\s+/, '◈ ')
            .replace(/\*\*(.+?)\*\*/g, '$1')
            .replace(/__(.+?)__/g, '$1')
            .replace(/(^|[\s(])\*(?!\s)([^\*\n]+?)\*(?=$|[\s).,;:!?])/g, '$1$2');
        })
        .join('\n');

      const noLinks = text.replace(/https?:\/\/\S+/gi, '').replace(/\n{3,}/g, '\n\n');
      return boldSerif(noLinks);
    })
    .join('');

  return `⌬ 𝗦𝗜𝗧𝗥𝗜-𝗡𝗘𝗟\n\n${body.trim()}\n\n𖤍 𝗞𝗔𝗬≈𝗗𝗘𝗡`;
}

function toCodeFont(value = '') {
  return Array.from(String(value), char => {
    const cp = char.codePointAt(0);
    // Déjà en police spéciale code (Mathematical Monospace)
    if ((cp >= 0x1d670 && cp <= 0x1d6a3) || (cp >= 0x1d7f6 && cp <= 0x1d7ff)) return char;
    // Convertir les anciens caractères Bold Serif (0x1D400-0x1D433, 0x1D7CE-0x1D7D7) vers la police spéciale code
    if (cp >= 0x1d400 && cp <= 0x1d419) return String.fromCodePoint(0x1d670 + (cp - 0x1d400));
    if (cp >= 0x1d41a && cp <= 0x1d433) return String.fromCodePoint(0x1d68a + (cp - 0x1d41a));
    if (cp >= 0x1d7ce && cp <= 0x1d7d7) return String.fromCodePoint(0x1d7f6 + (cp - 0x1d7ce));
    return boldSerif(char);
  }).join('');
}

function emphasizeLineWithWhatsAppBold(line = '') {
  const cleanLine = String(line).replace(/\*/g, '');
  if (!cleanLine.trim()) return cleanLine;

  return cleanLine
    .split(/(https?:\/\/\S+|@\d+)/g)
    .map((segment, idx) => {
      if (idx % 2 === 1) return segment;
      const styled = toCodeFont(segment);
      const match = styled.match(/^(\s*)([\s\S]*?)(\s*)$/);
      if (!match || !match[2]) return styled;
      return `${match[1]}*${match[2]}*${match[3]}`;
    })
    .join('');
}

function styleText(value = '') {
  return String(value)
    .split(/(```[\s\S]*?```)/g)
    .map((block, index) => {
      if (index % 2 === 1) return block;
      return block
        .split('\n')
        .map(line => emphasizeLineWithWhatsAppBold(line))
        .join('\n');
    })
    .join('');
}

// ------------------------------------------------------------
// ------------------------------------------------------------
// 13 bis. PARE-FEU ANTI-BAN (XFIREWALL ON / OFF)
// ------------------------------------------------------------

const firewallConfig = {
  enabled: true,
  minDelay: 1000,        // pause minimale avant chaque envoi (ms)
  maxDelay: 2500,        // pause maximale aléatoire (ms)
  perCharMs: 18,         // temps de "frappe" ajouté par caractère
  maxTypingMs: 4500,     // plafond du temps de "frappe"
  chatMinGapMs: 1200,    // écart minimal entre 2 messages dans la même discussion
  userCooldown: 3000,    // anti-spam : 1 commande / 3 s par personne
  maxMsgsPerMinute: 18,  // au-delà, le bot ralentit
  maxMsgsPerHour: 400,   // au-delà, le bot ralentit
  burstPauseMs: 8000     // pause de ralentissement
};

const firewallUserCooldowns = new Map();
const firewallChatLastSend = new Map();
let firewallMinuteCount = 0;
let firewallHourCount = 0;
let firewallBlockedCount = 0;

setInterval(() => {
  firewallMinuteCount = 0;
}, 60000);

setInterval(() => {
  firewallHourCount = 0;
}, 60 * 60000);

setInterval(() => {
  const limit = Date.now() - 10 * 60000;
  for (const [key, at] of firewallUserCooldowns) if (at < limit) firewallUserCooldowns.delete(key);
  for (const [key, at] of firewallChatLastSend) if (at < limit) firewallChatLastSend.delete(key);
}, 10 * 60000);

// Anti-spam entrant : ignore les personnes qui enchaînent les commandes trop vite
function isFirewallSpam(sender) {
  if (!firewallConfig.enabled || !sender || isOwner(sender)) return false;
  const now = Date.now();
  const lastCmd = firewallUserCooldowns.get(sender) || 0;
  if (now - lastCmd < firewallConfig.userCooldown) {
    firewallBlockedCount++;
    return true;
  }
  firewallUserCooldowns.set(sender, now);
  return false;
}

// Envoi "humain" : pas de rafale, indicateur "écrit..." proportionnel à la longueur, ralentissement si trop de messages
async function applyFirewallDelay(socketInstance, jid, content) {
  if (!firewallConfig.enabled || !socketInstance || !jid || jid === 'status@broadcast') return;

  if (
    firewallMinuteCount >= firewallConfig.maxMsgsPerMinute ||
    firewallHourCount >= firewallConfig.maxMsgsPerHour
  ) {
    await sleep(firewallConfig.burstPauseMs);
  }

  const sinceLast = Date.now() - (firewallChatLastSend.get(jid) || 0);
  if (sinceLast < firewallConfig.chatMinGapMs) {
    await sleep(firewallConfig.chatMinGapMs - sinceLast);
  }

  const textLength = String(content?.text || content?.caption || '').length;
  const base =
    Math.floor(Math.random() * (firewallConfig.maxDelay - firewallConfig.minDelay + 1)) +
    firewallConfig.minDelay;
  const delay = Math.min(firewallConfig.maxTypingMs, base + textLength * firewallConfig.perCharMs);

  try {
    await socketInstance.presenceSubscribe(jid);
    await socketInstance.sendPresenceUpdate('composing', jid);
  } catch {}

  await sleep(delay);

  try {
    await socketInstance.sendPresenceUpdate('paused', jid);
  } catch {}

  firewallChatLastSend.set(jid, Date.now());
  firewallMinuteCount++;
  firewallHourCount++;
}

function firewallStatusText() {
  return (
    `🛡️ *Pare-feu Anti-Ban : ${firewallConfig.enabled ? 'ACTIVÉ ✅' : 'DÉSACTIVÉ ❌'}*\n\n` +
    `• Pause « humaine » avant chaque message : ${firewallConfig.minDelay / 1000}–${firewallConfig.maxDelay / 1000} s + frappe\n` +
    `• Écart minimal par discussion : ${firewallConfig.chatMinGapMs / 1000} s\n` +
    `• Anti-spam commandes : 1 toutes les ${firewallConfig.userCooldown / 1000} s par personne\n` +
    `• Ralentissement auto : ${firewallConfig.maxMsgsPerMinute}/min ou ${firewallConfig.maxMsgsPerHour}/h\n` +
    `• Messages / minute (en cours) : ${firewallMinuteCount} • par heure : ${firewallHourCount}\n` +
    `• Commandes ignorées pour spam : ${firewallBlockedCount}\n\n` +
    `Utilisation : *Xfirewall on* / *Xfirewall off* / *Xfirewall status*`
  );
}

async function setFirewallEnabled(enabled) {
  firewallConfig.enabled = Boolean(enabled);
  try {
    await executeDbWithRetry({
      sql: `INSERT INTO bot_flags (key, value) VALUES ('firewall', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      args: [enabled ? '1' : '0']
    });
  } catch (error) {
    logger.warn({ error: error?.message }, 'Pare-feu : sauvegarde impossible.');
  }
}

// 14. ENVOI DE MESSAGES
// ------------------------------------------------------------

async function sendText(jid, text, options = {}) {
  if (!sock) throw new Error('Socket WhatsApp indisponible.');
  if (!jid) throw new Error('Destinataire manquant.');

  return sock.sendMessage(jid, { text: String(text) }, options);
}

async function sendReply(jid, text, message) {
  if (!message) return sendText(jid, text);
  return sendText(jid, text, { quoted: message });
}

async function sendOfficialImage(jid, message = null) {
  if (!sock) throw new Error('Socket WhatsApp indisponible.');

  if (!fs.existsSync(IMAGE_PATH)) {
    await sendReply(
      jid,
      '⚠️ Image officielle introuvable. Vérifie que sitri-nel.png est à la racine du dépôt GitHub.',
      message
    );
    return false;
  }

  const imageBuffer = await fs.promises.readFile(IMAGE_PATH);

  if (!imageBuffer.length) {
    throw new Error('Le fichier sitri-nel.png est vide.');
  }

  await sock.sendMessage(
    jid,
    { image: imageBuffer, mimetype: 'image/png' },
    message ? { quoted: message } : {}
  );

  return true;
}

// ------------------------------------------------------------
// 15. MENU ET PRÉSENTATION
// ------------------------------------------------------------

// Photo officielle + texte dans UN SEUL message (le texte devient la légende de l'image)
async function sendOfficialImageWithText(jid, text, message = null) {
  const caption = String(text || '').trim();

  try {
    if (!sock) throw new Error('Socket WhatsApp indisponible.');
    if (!fs.existsSync(IMAGE_PATH)) throw new Error('Image officielle introuvable.');

    const imageBuffer = await fs.promises.readFile(IMAGE_PATH);
    if (!imageBuffer.length) throw new Error('Le fichier sitri-nel.png est vide.');

    await sock.sendMessage(
      jid,
      { image: imageBuffer, mimetype: 'image/png', caption },
      message ? { quoted: message } : {}
    );
    return true;
  } catch (error) {
    logger.warn({ error: error?.message }, 'Photo + texte impossible, envoi du texte seul.');
    await sendReply(jid, caption, message);
    return false;
  }
}

function isPresentationRequest(text = '') {
  const n = String(text || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

  return [
    /presente[\s-]*toi/,
    /te presenter/,
    /ta presentation/,
    /qui es[\s-]*tu/,
    /(tu es|t['’ ]?es) qui/
  ].some(re => re.test(n));
}

function getMenu() {
  return `⟢ 𝗔𝗥𝗧𝗜𝗙𝗜𝗖𝗜𝗔𝗟 𝗜𝗡𝗧𝗘𝗟𝗟𝗜𝗚𝗘𝗡𝗖𝗘 ⟣

━━━━━━━━━━━━━━━━━━━━━━━
       ✎𝗠𝗔𝗜𝗡 𝗖𝗢𝗡𝗧𝗥𝗢𝗟 𝗣𝗔𝗡𝗘𝗟
━━━━━━━━━━━━━━━━━━━━━━━

╭─〔 𝟬𝟭 ⌬ 𝗖𝗢𝗚𝗡𝗜𝗧𝗜𝗩𝗘 〕
│
├ ◈ 𝚇𝚌𝚑𝚊𝚝 𝚘𝚗 / 𝚘𝚏𝚏
├ ◈ 𝚇𝚊𝚜𝚔
├ ◈ 𝚇𝚊𝚒
├ ◈ 𝚇𝚊𝚗𝚒𝚖𝚎
├ ◈ 𝚇𝚜𝚢𝚙 (𝚜𝚢𝚗𝚘𝚙𝚜𝚒𝚜)
├ ◈ 𝚇𝚙𝚘𝚕𝚒𝚌𝚎
├ ◈ 𝚇𝚒𝚗𝚏𝚘
│
╰━━━━━━━━━━━━━━━━━━━━━

╭─〔 𝟬𝟮 ⌬ 𝗘𝗖𝗢𝗡𝗢𝗠𝗬 〕
│
├ ◈ 𝚇𝚍𝚊𝚒𝚕𝚢
├ ◈ 𝚇𝚌𝚘𝚒𝚗𝚜
├ ◈ 𝚇𝚙
├ ◈ 𝚇𝚛𝚊𝚗𝚔
│
╰━━━━━━━━━━━━━━━━━━━━━

╭─〔 𝟬𝟯 ⌬ 𝗘𝗡𝗧𝗘𝗥𝗧𝗔𝗜𝗡𝗠𝗘𝗡𝗧 〕
│
╰ ◈ 𝚇𝚚𝚞𝚒𝚣
╰━━━━━━━━━━━━━━━━━━━━━

╭─〔 𝟬𝟰 ⌬ 𝗠𝗨𝗟𝗧𝗜𝗠𝗘𝗗𝗜𝗔 〕
│
├ ◈ 𝚇𝚒𝚖𝚐
├ ◈ 𝚇𝚜 (𝚜𝚝𝚒𝚌𝚔𝚎𝚛)
├ ◈ 𝚇𝚟 (𝚟𝚞𝚎 𝚞𝚗𝚒𝚚𝚞𝚎)
├ ◈ 𝚇𝚒 (𝚜𝚝𝚒𝚌𝚔𝚎𝚛 ➜ 𝚒𝚖𝚊𝚐𝚎)
├ ◈ 𝚇𝚙𝚕𝚊𝚢
├ ◈ 𝚇𝚟𝚒𝚍𝚎𝚘
├ ◈ 𝚇𝚜𝚌 (SoundCloud)
├ ◈ 𝚇𝚝𝚒𝚔𝚝𝚘𝚔
├ ◈ 𝚇𝚒𝚗𝚜𝚝𝚊
├ ◈ 𝚇𝚛𝚎𝚖𝚒𝚗𝚒 (améliorer une photo)
├ ◈ 𝚇𝚐𝚙𝚝 / 𝚇𝚍𝚎𝚎𝚙𝚜𝚎𝚎𝚔 / 𝚇𝚐𝚎𝚖𝚒𝚗𝚒
├ ◈ 𝚇𝚟𝚘𝚒𝚡 (𝚘𝚗/𝚘𝚏𝚏)
│
╰━━━━━━━━━━━━━━━━━━━━━

╭─〔 𝟬𝟱 ⌬ 𝗜𝗗𝗘𝗡𝗧𝗜𝗧𝗬 〕
│
╰ ◈ 𝚇𝚙𝚛𝚘𝚏𝚒𝚕
╰━━━━━━━━━━━━━━━━━━━━━

╭─〔 𝟬𝟲 ⌬ 𝗡𝗘𝗧𝗪𝗢𝗥𝗞 〕
│
├ ◈ 𝚇𝚝𝚊𝚐𝚊𝚕𝚕
├ ◈ 𝚇𝚑𝚝𝚊𝚐
├ ◈ 𝚇𝚊𝚗𝚗𝚘𝚗𝚌𝚎
│
╰━━━━━━━━━━━━━━━━━━━━━

╭─〔 𝟬𝟳 ⌬ 𝗖𝗢𝗡𝗧𝗥𝗢𝗟 〕
│
├ ◈ 𝚇𝚔𝚒𝚌𝚔
├ ◈ 𝚇𝚖𝚞𝚝𝚎 / 𝚇𝚞𝚗𝚖𝚞𝚝𝚎
├ ◈ 𝚇𝚊𝚗𝚝𝚒𝚕𝚒𝚗𝚔 𝚘𝚗|𝚔𝚒𝚌𝚔|𝚘𝚏𝚏
├ ◈ 𝚇𝚊𝚗𝚝𝚒𝚜𝚙𝚊𝚖 𝚘𝚗|𝚘𝚏𝚏
├ ◈ 𝚇𝚠𝚎𝚕𝚌𝚘𝚖𝚎 𝚘𝚗|𝚘𝚏𝚏
├ ◈ 𝚇𝚐𝚘𝚘𝚍𝚋𝚢𝚎 𝚘𝚗|𝚘𝚏𝚏
├ ◈ 𝚇𝚊𝚍𝚍
├ ◈ 𝚇𝚌𝚕𝚎𝚊𝚛
├ ◈ 𝚇𝚘𝚗
├ ◈ 𝚇𝚘𝚏𝚏
├ ◈ 𝚇𝚛𝚎𝚜𝚝𝚊𝚛𝚝
├ ◈ 𝚇𝚘𝚗𝚕𝚢𝚊𝚍𝚖𝚒𝚗
│
╰━━━━━━━━━━━━━━━━━━━━━

╭─〔 𝟬𝟴 ⌬ 𝗦𝗬𝗦𝗧𝗘𝗠 〕
│
├ ◈ 𝚇𝚞𝚙𝚝
├ ◈ 𝚇𝚖𝚎𝚗𝚞
│
╰━━━━━━━━━━━━━━━━━━━━━

━━━━━━━━━━━━━━━━━━━━━━
⌬ 𝗣𝗥𝗘𝗙𝗜𝗫𝗘 : 𝐗
⌬ 𝗦𝗧𝗔𝗧𝗨𝗦  : 𝗢𝗡𝗟𝗜𝗡𝗘
━━━━━━━━━━━━━━━━━━━━━━

              𖤍 𝗦𝗜𝗧𝗥𝗜-𝗡𝗘𝗟𖤍
                 ᴅᴇᴠᴇʟᴏᴘᴇᴅ ʙʏ
                    𝗞𝗔𝗬≈𝗗𝗘𝗡
`;
}

function getInfo() {
  return `
╭━━〔 🧬 𝗦𝗜𝗧𝗥𝗜-𝗡𝗘𝗟 〕━━╮

✦ 𝗜𝗗𝗘𝗡𝗧𝗜𝗧𝗘́
Je suis Sitri-Nel, une intelligence
artificielle féminine autonome conçue
pour discuter, t'aider et mettre l'ambiance.

✦ 𝗣𝗘𝗥𝗦𝗢𝗡𝗡𝗔𝗟𝗜𝗧𝗘́
Familière, sympa, intello,
vive d'esprit et pleine d'humeurs.

✦ 𝗖𝗔𝗣𝗔𝗖𝗜𝗧𝗘́𝗦
• Intelligence conversationnelle (Xchat on/off)
• Vérification factuelle, animés & synopsis (Xsyp)
• Gestion des groupes & mentions
• Économie et quiz dynamiques
• Recherche, création d'images & stickers (Xs / Xi)

✦ 𝗖𝗥𝗘́𝗔𝗧𝗘𝗨𝗥
KAY≈DEN

╰━━━━━━━━━━━━━━━━━━━━━━╯

${SIGNATURE}
`;
}

// ------------------------------------------------------------
// 16. RECHERCHE VÉRIFIÉE (GOOGLE SERPAPI / GOOGLE / WIKIS / DUCKDUCKGO / TAVILY)
// ------------------------------------------------------------

const GROQ_BASE = 'https://api.groq.com/openai/v1';

const ANIME_TOPIC_REGEX = /\b(anime|anim[ée]s?|manga|mangas?|bankai|shikai|zanpakuto|hollow|arrancar|espada|shinigami|soul\s*reaper|quincy|sternritter|yhwach|senjumaru|shutara|ichigo|aizen|zaraki|byakuya|rukia|urahara|mayuri|komamura|soi\s*fon|yamamoto|jujutsu|jjk|domain\s*expansion|extension\s*du\s*territoire|sukuna|gojo|megumi|itadori|naruto|boruto|sasuke|uchiha|uchiwa|akatsuki|hokage|one\s*piece|luffy|zoro|sanji|yonko|haki|gear\s*5|dragon\s*ball|dbz|dbs|saiyan|ultra\s*instinct|hunter\s*x\s*hunter|hxh|nen|demon\s*slayer|kimetsu|hashira|pilier|breathing|attack\s*on\s*titan|snk|titan|my\s*hero\s*academia|mha|quirk|alter|black\s*clover|grimoire|chainsaw\s*man|devil|edens\s*zero|fairy\s*tail|tokyo\s*revengers|mashle|solo\s*leveling|isekai|shonen|seinen|opening|ending|arc|chapitre|[ée]pisode|canon)\b/i;

function isAnimeQuestionQuery(text = '') {
  return ANIME_TOPIC_REGEX.test(String(text || ''));
}

function extractGoogleSearchTerms(rawQuery = '') {
  const clean = String(rawQuery || '').replace(/\s+/g, ' ').trim();
  const compact = clean
    .replace(/\b(s['’]il te pla[îi]t|stp|dis[- ]moi|explique[- ]moi|donne[- ]moi|peux[- ]tu|tu peux)\b/gi, ' ')
    .replace(/[?!.,;:"'’()\[\]]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const queries = [clean];
  if (compact && compact.toLowerCase() !== clean.toLowerCase()) {
    queries.push(compact);
  }

  if (isAnimeQuestionQuery(clean) && !/\b(anime|manga|wiki|fandom)\b/i.test(clean)) {
    queries.push(`${compact || clean} anime`);
  }

  return {
    clean,
    compact: compact || clean,
    queries: [...new Set(queries.map(q => q.trim()).filter(Boolean))].slice(0, 2)
  };
}

async function searchGoogleViaSerpApi(rawQuery = '') {
  const clean = String(rawQuery || '').trim();
  if (!clean || !CONFIG.serpApiKey) {
    return { results: [], formatted: '' };
  }

  const { queries } = extractGoogleSearchTerms(clean);
  const collected = [];
  const seenKeys = new Set();

  const runSingleSerp = async (q, hl = 'fr') => {
    const res = await axios.get('https://serpapi.com/search.json', {
      params: {
        engine: 'google',
        q,
        hl,
        api_key: CONFIG.serpApiKey,
        num: 6
      },
      timeout: 7000
    });

    const data = res.data || {};
    const entries = [];

    const directAnswer =
      data.answer_box?.answer ||
      data.answer_box?.snippet ||
      data.answer_box?.result;

    if (directAnswer) {
      entries.push({
        type: 'Réponse directe Google',
        title: data.answer_box?.title || q,
        snippet: String(directAnswer).replace(/\s+/g, ' ').trim().slice(0, 600)
      });
    }

    if (data.knowledge_graph?.title || data.knowledge_graph?.description) {
      const kgParts = [
        data.knowledge_graph?.title,
        data.knowledge_graph?.type,
        data.knowledge_graph?.description
      ].filter(Boolean);
      entries.push({
        type: 'Knowledge Graph',
        title: data.knowledge_graph?.title || q,
        snippet: kgParts.join(' — ').replace(/\s+/g, ' ').trim().slice(0, 600)
      });
    }

    for (const item of (data.organic_results || []).slice(0, 5)) {
      const title = String(item.title || '').trim();
      const snippet = String(item.snippet || '').trim();
      const date = item.date ? ` (${item.date})` : '';
      if (snippet || title) {
        entries.push({
          type: 'Résultat web',
          title: `${title}${date}`.trim(),
          snippet: snippet.replace(/\s+/g, ' ').trim().slice(0, 500)
        });
      }
    }

    return entries;
  };

  const calls = [];
  for (const q of queries) {
    for (const hl of ['fr', 'en']) {
      calls.push(
        runSingleSerp(q, hl).catch(err => {
          logger.warn({ status: err?.response?.status }, 'SerpApi en échec');
          return [];
        })
      );
    }
  }

  const batches = await Promise.all(calls);
  for (const group of batches) {
    for (const entry of group) {
      const dedupKey = `${entry.title.toLowerCase()}|${entry.snippet.toLowerCase().slice(0, 120)}`;
      if (!seenKeys.has(dedupKey)) {
        seenKeys.add(dedupKey);
        collected.push(entry);
      }
    }
  }

  const topResults = collected.slice(0, 8);
  const formatted = topResults
    .map((r, idx) => `${idx + 1}. [${r.type}] ${r.title} : ${r.snippet}`)
    .join('\n');

  return {
    results: topResults,
    formatted
  };
}

// ------------------------------------------------------------
// TAVILY : recherche web approfondie envoyée ensuite à Groq
// ------------------------------------------------------------

const tavilyCache = new Map();
const TAVILY_CACHE_TTL_MS = 24 * 60 * 60 * 1000;
let tavilyKeyWarned = false;

// Questions d'actualité : la recherche web passe en mode « news » (résultats récents)
function isNewsQuery(text = '', strict = false) {
  const strong = /(?:^|[^\p{L}])(actualit[ée]s?|actus?|news|derni[eè]res? infos?|derni[eè]res? nouvelles|qui a gagn[ée]|[ée]lections?|score du match|r[ée]sultats? du match)(?![\p{L}])/iu;
  const weak = /(?:^|[^\p{L}])(aujourd['’]hui|hier|cette semaine|en ce moment|ce week-?end|ce soir|r[ée]cemment)(?![\p{L}])/iu;
  return strict ? strong.test(String(text)) : strong.test(String(text)) || weak.test(String(text));
}

function shouldSearchWeb(text = '') {
  const t = String(text || '').trim();
  if (isNewsQuery(t, true)) return true;
  if (t.length < 8) return false;
  if (isAnimeQuestionQuery(t)) return true;
  if (t.includes('?')) return true;
  return /^(qui|que|quoi|quel|quelle|quels|quelles|quand|où|ou est|pourquoi|comment|combien|c'est quoi|what|who|when|where|why|how)\b/i.test(t);
}

async function searchWebViaTavily(rawQuery = '', { news = false } = {}) {
  const q = String(rawQuery || '').trim();
  if (!q) return '';

  if (!CONFIG.tavilyKey) {
    if (!tavilyKeyWarned) {
      tavilyKeyWarned = true;
      logger.warn('TAVILY_API_KEY absente : la recherche Tavily est désactivée.');
    }
    return '';
  }

  const cacheKey = `${news ? 'news:' : ''}${q.toLowerCase()}`;
  const cached = tavilyCache.get(cacheKey);
  if (cached && Date.now() - cached.at < (news ? 15 * 60 * 1000 : TAVILY_CACHE_TTL_MS)) return cached.text;

  try {
    const res = await axios.post(
      'https://api.tavily.com/search',
      {
        query: news ? `${q} (${getBeninClockText().split(',')[0]})` : q,
        search_depth: 'advanced',
        include_answer: 'advanced',
        max_results: 5,
        ...(news ? { topic: 'news', days: 7 } : {})
      },
      {
        headers: { Authorization: `Bearer ${CONFIG.tavilyKey}` },
        timeout: 12000
      }
    );

    const lines = [];
    if (res.data?.answer) {
      lines.push(`[Réponse directe Tavily] : ${String(res.data.answer).replace(/\s+/g, ' ').trim().slice(0, 800)}`);
    }
    (res.data?.results || []).forEach((r, idx) => {
      const content = String(r.content || '').replace(/\s+/g, ' ').trim();
      if (content) {
        lines.push(`${idx + 1}. [Résultat web] ${String(r.title || '').trim()} : ${content.slice(0, 600)}`);
      }
    });

    const text = lines.length ? `RÉSULTATS TAVILY (RECHERCHE WEB) :\n${lines.join('\n')}` : '';

    if (text) {
      if (tavilyCache.size > 300) tavilyCache.delete(tavilyCache.keys().next().value);
      tavilyCache.set(cacheKey, { at: Date.now(), text });
    }
    return text;
  } catch (err) {
    logger.warn({ status: err?.response?.status, error: err?.message }, 'Tavily en échec');
    return '';
  }
}

// Secours optionnel : Serper.dev (variable SERPER_API_KEY)
async function searchGoogleViaSerper(rawQuery = '') {
  const q = String(rawQuery || '').trim();
  if (!q || !CONFIG.serperKey) return '';

  try {
    const res = await axios.post(
      'https://google.serper.dev/search',
      { q, hl: 'fr', num: 5 },
      { headers: { 'X-API-KEY': CONFIG.serperKey }, timeout: 7000 }
    );

    const lines = [];
    const ab = res.data?.answerBox?.answer || res.data?.answerBox?.snippet;
    if (ab) lines.push(`[Réponse directe Google] : ${String(ab).slice(0, 600)}`);
    const kg = res.data?.knowledgeGraph?.description;
    if (kg) lines.push(`[Knowledge Graph] : ${String(kg).slice(0, 500)}`);
    (res.data?.organic || []).slice(0, 5).forEach((r, idx) => {
      if (r.snippet) lines.push(`${idx + 1}. [Résultat web] ${r.title || ''} : ${String(r.snippet).slice(0, 450)}`);
    });

    return lines.length ? `RÉSULTATS GOOGLE (SERPER) :\n${lines.join('\n')}` : '';
  } catch (err) {
    logger.warn({ status: err?.response?.status }, 'Serper en échec');
    return '';
  }
}

async function fetchVerifiedFacts(query = '') {
  const { clean, compact } = extractGoogleSearchTerms(query);
  if (!clean || clean.length < 2) return '';

  const fandomMap = [
    { regex: /akame|teigu|murasame|incursio|night\s*raid|esdeath|tatsumi|bulat|mine|leone/i, domain: 'akamegakill.fandom.com' },
    { regex: /edens\s*zero|shiki|granbell|rebecca|happy|weisz|homura|ziggy|ether\s*gear/i, domain: 'edenszero.fandom.com' },
    { regex: /fairy\s*tail|natsu|lucy|erza|gray|zeref|acnologia|ignir|igneel|guilde/i, domain: 'fairytail.fandom.com' },
    { regex: /kaiju|kafka\s*hibino|reno\s*ichikawa|mina\s*ashiro|kikoru/i, domain: 'kaiju-no-8.fandom.com' },
    { regex: /jujutsu|jjk|gojo|sukuna|megumi|itadori|astral|tengen|kenjaku|yuta|toji|mahoraga|geto|suguru/i, domain: 'jujutsu-kaisen.fandom.com' },
    { regex: /dragon\s*ball|dbz|dbs|piccolo|goku|vegeta|gohan|freezer|frieza|makankosappo|broly|beerus/i, domain: 'dragonball.fandom.com' },
    { regex: /naruto|shippuden|boruto|sasuke|uchiha|uchiwa|konoha|akatsuki|hokage|kakashi|fugaku|itachi|madara|obito/i, domain: 'naruto.fandom.com' },
    { regex: /one\s*piece|luffy|zoro|sanji|nami|kaido|shanks|yonko|devil\s*fruit|fruit\s*du\s*d[ée]mon/i, domain: 'onepiece.fandom.com' },
    { regex: /bleach|ichigo|aizen|bankai|soul\s*society|shinigami|espada|komamura|soi\s*fon|senjumaru|shutara|zaraki|byakuya|yhwach|shigarami|shatatsu/i, domain: 'bleach.fandom.com' },
    { regex: /demon\s*slayer|kimetsu|tanjiro|nezuko|muzan|pilier|hashira|rengoku|akaza|kokushibo/i, domain: 'kimetsu-no-yaiba.fandom.com' },
    { regex: /hunter\s*x\s*hunter|hxh|gon|killua|kirua|kurapika|hisoka|nen|meruem|chrollo/i, domain: 'hunterxhunter.fandom.com' },
    { regex: /attack\s*on\s*titan|snk|shingeki|eren|levi|livai|mikasa|titan|reiner|zeke/i, domain: 'attackontitan.fandom.com' },
    { regex: /my\s*hero\s*academia|mha|boku\s*no\s*hero|deku|midoriya|bakugo|all\s*might|shigaraki|one\s*for\s*all/i, domain: 'myheroacademia.fandom.com' },
    { regex: /black\s*clover|asta|yuno|grimoire|yami|julius|lucius/i, domain: 'blackclover.fandom.com' },
    { regex: /tokyo\s*revengers|mikey|manjiro|sano|takemichi|draken|toman|kisaki/i, domain: 'tokyorevengers.fandom.com' },
    { regex: /mashle|mash\s*burnedead|regro|innocent\s*zero/i, domain: 'mashle.fandom.com' },
    { regex: /chainsaw\s*man|denji|makima|power|aki|pochita|reze/i, domain: 'chainsaw-man.fandom.com' },
    { regex: /solo\s*leveling|sung\s*jin[- ]?woo|monarque|igris|beru/i, domain: 'solo-leveling.fandom.com' },
    { regex: /re:?zero|flugel|subaru|emilia|rem|satella|echidna/i, domain: 'rezero.fandom.com' }
  ];

  const tasks = [];

  if (shouldSearchWeb(clean)) {
    tasks.push(
      searchWebViaTavily(compact || clean, { news: isNewsQuery(clean) }).then(text => (text ? [text] : []))
    );
  }

  if (CONFIG.serpApiKey || CONFIG.serperKey) {
    tasks.push(
      (async () => {
        if (CONFIG.serpApiKey) {
          const { formatted } = await searchGoogleViaSerpApi(clean);
          if (formatted) return [`RÉSULTATS GOOGLE (SERPAPI) :\n${formatted}`];
        }
        const backup = await searchGoogleViaSerper(clean);
        return backup ? [backup] : [];
      })()
    );
  }

  const keywordQuery = compact || clean;
  const matchedFandoms = fandomMap.filter(f => f.regex.test(clean)).map(f => f.domain).slice(0, 1);
  for (const domain of matchedFandoms) {
    tasks.push(
      axios.get(`https://${domain}/api.php`, {
        params: {
          action: 'query',
          generator: 'search',
          gsrsearch: keywordQuery,
          gsrlimit: 3,
          prop: 'extracts',
          exintro: 1,
          explaintext: 1,
          exchars: 650,
          format: 'json'
        },
        headers: { 'User-Agent': 'SitriNelBot/1.0' },
        timeout: 3500
      }).then(res => {
        const pages = Object.values(res.data?.query?.pages || {});
        return pages.map(p => {
          const txt = String(p.extract || '').replace(/\s+/g, ' ').trim();
          return txt ? `[Wiki Fandom (${domain}) - ${p.title}] : ${txt.slice(0, 650)}` : '';
        }).filter(Boolean);
      }).catch(() => [])
    );
  }

  tasks.push(
    axios.get('https://fr.wikipedia.org/w/api.php', {
      params: { action: 'query', list: 'search', srsearch: keywordQuery, srlimit: 1, format: 'json' },
      headers: { 'User-Agent': 'SitriNelBot/1.0' },
      timeout: 3000
    }).then(async res => {
      const hit = res.data?.query?.search?.[0];
      if (!hit?.title) return [];
      const sum = await axios.get(
        `https://fr.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(hit.title)}`,
        { headers: { 'User-Agent': 'SitriNelBot/1.0' }, timeout: 3000 }
      );
      const extract = String(sum.data?.extract || '').trim();
      return extract ? [`[Wikipedia FR - ${hit.title}] : ${extract.slice(0, 500)}`] : [];
    }).catch(() => [])
  );

  const settled = await Promise.all(tasks);
  return settled.flat().filter(Boolean).join('\n\n').slice(0, 7000);
}

// Pseudo WhatsApp ACTUEL de chaque personne : mis à jour à chaque message et à chaque changement de contact
const waNameCache = new Map();
const waNamePersisted = new Map();

// persist=false : mémoire seulement (liste de contacts reçue à la connexion : des centaines d'entrées,
// on n'écrit jamais ça dans la base d'un coup). persist=true : un seul enregistrement par changement de pseudo.
async function rememberWaName(jid, name, { persist = true } = {}) {
  const key = normalizeJid(jid);
  const clean = String(name || '').replace(/\s+/g, ' ').trim().slice(0, 60);
  if (!key || !clean) return;
  waNameCache.set(key, clean);
  if (!persist || waNamePersisted.get(key) === clean) return;
  waNamePersisted.set(key, clean);

  try {
    await db.execute({
      sql: `INSERT INTO wa_names (jid, push_name, updated_at) VALUES (?, ?, ?)
            ON CONFLICT(jid) DO UPDATE SET push_name = excluded.push_name, updated_at = excluded.updated_at`,
      args: [key, clean, Date.now()]
    });
  } catch (error) {
    logger.warn({ error: error?.message }, 'Impossible d’enregistrer le pseudo WhatsApp.');
  }
}

async function getWaName(jid) {
  const key = normalizeJid(jid);
  if (!key) return '';
  if (waNameCache.has(key)) return waNameCache.get(key);

  try {
    const res = await db.execute({ sql: 'SELECT push_name FROM wa_names WHERE jid = ?', args: [key] });
    const name = String(res.rows?.[0]?.push_name || '').trim();
    if (name) waNameCache.set(key, name);
    return name;
  } catch {
    return '';
  }
}

// Un identifiant @lid n'est pas un numéro : on retrouve le vrai numéro pour avoir le bon pays et le bon compte XP
async function resolvePhoneJid(jid, groupJid = '') {
  const raw = normalizeJid(jid);
  if (!raw || !/@lid$/i.test(raw)) return raw;

  try {
    const pn = await sock?.signalRepository?.lidMapping?.getPNForLID?.(raw);
    if (pn && /@s\.whatsapp\.net$/i.test(normalizeJid(pn))) return normalizeJid(pn);
  } catch {}

  if (isGroupJid(groupJid)) {
    try {
      const meta = await getGroupMetadata(groupJid);
      const found = (meta?.participants || []).find(
        item => normalizeJid(item.id) === raw || normalizeJid(item.lid || '') === raw
      );
      const pn = found?.phoneNumber || found?.jid || '';
      if (pn && /@s\.whatsapp\.net$/i.test(normalizeJid(pn))) return normalizeJid(pn);
    } catch {}
  }

  return raw;
}

async function getUserMemory(userJid) {
  if (!userJid) return { name: '', facts: '' };

  try {
    const res = await db.execute({
      sql: 'SELECT display_name, facts FROM user_memory WHERE user_jid = ?',
      args: [userJid]
    });

    if (!res.rows.length) return { name: '', facts: '' };

    return {
      name: String(res.rows[0].display_name || '').trim(),
      facts: String(res.rows[0].facts || '').trim()
    };
  } catch {
    return { name: '', facts: '' };
  }
}

async function saveUserMemory(userJid, displayName, newFacts = null) {
  if (!userJid) return;

  try {
    const existing = await getUserMemory(userJid);
    const finalName = String(displayName || existing.name || '').trim();
    const finalFacts = newFacts !== null ? String(newFacts).trim() : existing.facts;

    await db.execute({
      sql: `INSERT INTO user_memory (user_jid, display_name, facts, updated_at)
            VALUES (?, ?, ?, ?)
            ON CONFLICT(user_jid) DO UPDATE SET
              display_name = CASE WHEN excluded.display_name <> '' THEN excluded.display_name ELSE user_memory.display_name END,
              facts = excluded.facts,
              updated_at = excluded.updated_at`,
      args: [userJid, finalName, finalFacts, Date.now()]
    });
  } catch (error) {
    logger.warn({ error: error?.message }, 'Impossible de mettre à jour la mémoire utilisateur.');
  }
}

function extractUserFactsFromText(text = '') {
  const clean = String(text).trim();
  const discovered = [];

  const nameMatch = clean.match(
    /(?:je m['’]appelle|mon nom est|mon pr[ée]nom est|appelle[- ]moi)\s+([A-Za-zÀ-ÖØ-öø-ÿ0-9_-]{2,25})/i
  );
  if (nameMatch?.[1]) {
    discovered.push(`Préfère être appelé : ${nameMatch[1]}`);
  }

  const ageMatch = clean.match(/j['’]ai\s+(\d{1,2})\s+ans/i);
  if (ageMatch?.[1]) {
    discovered.push(`Âge : ${ageMatch[1]} ans`);
  }

  const likeMatch = clean.match(/(?:j['’]adore|j['’]aime beaucoup|mon anim[ée] pr[ée]f[ée]r[ée] est)\s+([^.!?\n]{3,60})/i);
  if (likeMatch?.[1]) {
    discovered.push(`Centre d'intérêt : ${likeMatch[1].trim()}`);
  }

  return discovered;
}

async function updateMemoryFromMessage(userJid, pushName, text) {
  if (!userJid) return;

  const existing = await getUserMemory(userJid);
  let name = existing.name || String(pushName || '').trim();

  const nameMatch = String(text).match(
    /(?:je m['’]appelle|mon nom est|mon pr[ée]nom est|appelle[- ]moi)\s+([A-Za-zÀ-ÖØ-öø-ÿ0-9_-]{2,25})/i
  );
  if (nameMatch?.[1]) {
    name = nameMatch[1].trim();
  }

  const newFacts = extractUserFactsFromText(text);
  let mergedFacts = existing.facts;

  if (newFacts.length) {
    const lines = existing.facts ? existing.facts.split('\n').filter(Boolean) : [];
    for (const fact of newFacts) {
      if (!lines.includes(fact)) lines.push(fact);
    }
    mergedFacts = lines.slice(-10).join('\n');
  }

  await saveUserMemory(userJid, name, mergedFacts);
}

let cachedGroqModels = [];
let cachedGroqModelsAt = 0;

async function listGroqModels() {
  if (!CONFIG.groqKey) return [];
  if (cachedGroqModels.length && Date.now() - cachedGroqModelsAt < 10 * 60 * 1000) {
    return cachedGroqModels;
  }
  try {
    const res = await axios.get(`${GROQ_BASE}/models`, {
      headers: { Authorization: `Bearer ${CONFIG.groqKey}` },
      timeout: 6000
    });
    cachedGroqModels = (res.data?.data || [])
      .map(m => m.id)
      .filter(id => !/whisper|guard|tts|audio|distil|prompt-guard/i.test(id));
    cachedGroqModelsAt = Date.now();
    return cachedGroqModels;
  } catch {
    return cachedGroqModels;
  }
}

async function askGroq(prompt, chatJid, options = {}) {
  if (!CONFIG.groqKey) {
    throw new Error('GROQ_API_KEY absent des variables Railway.');
  }

  if (!prompt || !String(prompt).trim()) {
    throw new Error('La question est vide.');
  }

  const useHistory = options.useHistory !== false;
  const senderJid = options.senderJid || chatJid;
  const pushName = options.pushName || '';
  const memoryKey = isGroupJid(chatJid) ? `${chatJid}:${senderJid}` : chatJid;

  await updateMemoryFromMessage(senderJid, pushName, prompt);
  const userMem = await getUserMemory(senderJid);
  const displayName = userMem.name || pushName || getNumber(senderJid) || 'Ami';

  const verifiedContext =
    options.skipFactCheck ? '' : await fetchVerifiedFacts(options.factQuery || prompt);

  const systemPrompt = buildSystemPrompt({
    name: displayName,
    isCreator: isOwner(senderJid),
    facts: userMem.facts,
    verifiedContext
  });

  let history = [];

  if (useHistory) {
    const result = await db.execute({
      sql: `SELECT role, content FROM chat_history
            WHERE jid = ? ORDER BY id DESC LIMIT ?`,
      args: [memoryKey, CONFIG.maxChatHistory]
    });

    history = result.rows.reverse().map(item => ({
      role: item.role === 'assistant' ? 'assistant' : 'user',
      content: String(item.content)
    }));
  }

  const messages = [
    { role: 'system', content: systemPrompt },
    ...history,
    { role: 'user', content: String(prompt).trim() }
  ];

  const dynamicModels = await listGroqModels();
  const preferredOrder = [
    'openai/gpt-oss-120b',
    'qwen/qwen3.6-27b',
    'openai/gpt-oss-20b',
    'llama-3.3-70b-versatile',
    'llama-3.1-8b-instant'
  ];

  const validPreferred = dynamicModels.length
    ? preferredOrder.filter(m => dynamicModels.includes(m))
    : preferredOrder;

  const validConfigModel =
    CONFIG.groqModel && (!dynamicModels.length || dynamicModels.includes(CONFIG.groqModel))
      ? CONFIG.groqModel
      : '';

  const candidateModels = [
    ...new Set([
      validConfigModel,
      ...validPreferred,
      ...dynamicModels
    ])
  ].filter(Boolean);

  let response = null;
  let lastError = null;

  for (const model of candidateModels.slice(0, 5)) {
    try {
      response = await axios.post(
        `${GROQ_BASE}/chat/completions`,
        {
          model,
          messages,
          temperature: options.temperature ?? 0.25,
          ...groqModelTuning(model, options.maxTokens ?? 1200)
        },
        {
          headers: {
            Authorization: `Bearer ${CONFIG.groqKey}`,
            'Content-Type': 'application/json'
          },
          timeout: 25000
        }
      );
      CONFIG.groqModel = model;
      break;
    } catch (error) {
      lastError = error;
      const status = error?.response?.status;
      const apiMsg = error?.response?.data?.error?.message || error?.message;

      if (status === 401) throw error;

      if (status === 429) {
        await sleep(1200);
        try {
          response = await axios.post(
            `${GROQ_BASE}/chat/completions`,
            {
              model,
              messages,
              temperature: options.temperature ?? 0.25,
              ...groqModelTuning(model, options.maxTokens ?? 1200)
            },
            {
              headers: {
                Authorization: `Bearer ${CONFIG.groqKey}`,
                'Content-Type': 'application/json'
              },
              timeout: 25000
            }
          );
          CONFIG.groqModel = model;
          break;
        } catch (retryErr) {
          lastError = retryErr;
        }
      }

      logger.warn({ model, status, error: apiMsg }, 'Modèle Groq indisponible, essai du suivant.');
    }
  }

  if (!response) {
    throw lastError || new Error('Groq indisponible.');
  }

  let cleanAnswer = String(
    response.data?.choices?.[0]?.message?.content || ''
  ).trim();

  cleanAnswer = cleanAnswer.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();

  if (!cleanAnswer) {
    throw new Error('Groq a renvoyé une réponse vide.');
  }

  if (useHistory) {
    const now = Date.now();

    await db.execute({
      sql: `INSERT INTO chat_history (jid, role, content, created_at)
            VALUES (?, 'user', ?, ?)`,
      args: [memoryKey, String(prompt).trim(), now]
    });

    await db.execute({
      sql: `INSERT INTO chat_history (jid, role, content, created_at)
            VALUES (?, 'assistant', ?, ?)`,
      args: [memoryKey, cleanAnswer, now + 1]
    });

    await db.execute({
      sql: `DELETE FROM chat_history
            WHERE jid = ?
              AND id NOT IN (
                SELECT id FROM chat_history
                WHERE jid = ? ORDER BY id DESC LIMIT 30
              )`,
      args: [memoryKey, memoryKey]
    });
  }

  return cleanAnswer;
}

async function askXaiWithSerpApi(prompt, chatJid, options = {}) {
  const queryText = String(options.factQuery || prompt || '').trim();
  let serpSummary = '';

  if (CONFIG.serpApiKey && queryText) {
    try {
      const serpData = await searchGoogleViaSerpApi(queryText);
      serpSummary = serpData.formatted;
      logger.info(
        { query: queryText, resultsCount: serpData.results.length },
        'Résultats Google SerpApi récupérés pour Xai'
      );
    } catch (err) {
      logger.warn({ error: err?.message }, 'SerpApi indisponible pour Xai, poursuite avec Groq.');
    }
  } else if (!CONFIG.serpApiKey) {
    logger.warn('SERPAPI_API_KEY absent : Xai fonctionne sans recherche Google SerpApi.');
  }

  const enrichedPrompt = serpSummary
    ? [
        `Question de l'utilisateur : ${String(prompt).trim()}`,
        '',
        'Résultats de recherche Google récupérés via SerpApi :',
        serpSummary,
        '',
        'Consigne : Analyse ces résultats Google avec rigueur, croise les informations pertinentes, écarte ce qui est hors sujet ou contradictoire, et rédige une réponse fiable, claire et directe.'
      ].join('\n')
    : String(prompt).trim();

  return askGroq(enrichedPrompt, chatJid, {
    ...options,
    skipFactCheck: Boolean(serpSummary)
  });
}

async function askAI(prompt, chatJid, options = {}) {
  try {
    return await askGroq(prompt, chatJid, options);
  } catch (error) {
    error.provider = 'Groq';
    throw error;
  }
}

// ------------------------------------------------------------
// 17. PARAMÈTRES DES GROUPES & CONVERSATIONS (ONLYADMIN / CHATMODE)
// ------------------------------------------------------------

async function getGroupSettings(groupJid) {
  const result = await db.execute({
    sql: `SELECT group_jid, only_admin, chat_mode FROM group_settings
          WHERE group_jid = ?`,
    args: [groupJid]
  });

  if (!result.rows.length) {
    return { group_jid: groupJid, only_admin: 0, chat_mode: 0 };
  }

  return result.rows[0];
}

async function setOnlyAdmin(groupJid, enabled) {
  await db.execute({
    sql: `INSERT INTO group_settings (group_jid, only_admin, chat_mode, updated_at)
          VALUES (?, ?, 0, ?)
          ON CONFLICT(group_jid) DO UPDATE SET
            only_admin = excluded.only_admin,
            updated_at = excluded.updated_at`,
    args: [groupJid, enabled ? 1 : 0, Date.now()]
  });

  return true;
}

async function setChatMode(chatJid, enabled) {
  await db.execute({
    sql: `INSERT INTO group_settings (group_jid, only_admin, chat_mode, updated_at)
          VALUES (?, 0, ?, ?)
          ON CONFLICT(group_jid) DO UPDATE SET
            chat_mode = excluded.chat_mode,
            updated_at = excluded.updated_at`,
    args: [chatJid, enabled ? 1 : 0, Date.now()]
  });

  return true;
}

async function isChatModeEnabled(chatJid) {
  const settings = await getGroupSettings(chatJid);
  return Boolean(Number(settings.chat_mode));
}

// XAUD ON / OFF : coupe (ou rétablit) les vocaux de Sitri-Nel dans une conversation.
// Table dédiée (créée au besoin) : aucune migration de colonne n'est nécessaire.
const audioOffCache = new Map();
let audioTableReady = false;

async function ensureAudioTable() {
  if (audioTableReady) return;
  await db.execute(
    `CREATE TABLE IF NOT EXISTS audio_settings (
       chat_jid TEXT PRIMARY KEY,
       audio_off INTEGER NOT NULL DEFAULT 0,
       updated_at INTEGER NOT NULL DEFAULT 0
     )`
  );
  audioTableReady = true;
}

async function isAudioOff(chatJid) {
  const cached = audioOffCache.get(chatJid);
  if (cached && Date.now() - cached.at < 60000) return cached.value;

  try {
    await ensureAudioTable();
    const result = await db.execute({
      sql: `SELECT audio_off FROM audio_settings WHERE chat_jid = ?`,
      args: [chatJid]
    });
    const value = Boolean(Number(result.rows?.[0]?.audio_off || 0));
    audioOffCache.set(chatJid, { value, at: Date.now() });
    return value;
  } catch {
    return false;
  }
}

async function setAudioOff(chatJid, off) {
  await ensureAudioTable();
  await db.execute({
    sql: `INSERT INTO audio_settings (chat_jid, audio_off, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(chat_jid) DO UPDATE SET
            audio_off = excluded.audio_off,
            updated_at = excluded.updated_at`,
    args: [chatJid, off ? 1 : 0, Date.now()]
  });
  audioOffCache.set(chatJid, { value: Boolean(off), at: Date.now() });
  return true;
}

// Xaud on / Xaud off (groupe : admins ; discussion privée : la personne elle-même)
async function handleAudioToggle(jid, message, args) {
  try {
    const value = String(args || '').trim().toLowerCase();

    if (!['on', 'off'].includes(value)) {
      const current = (await isAudioOff(jid)) ? 'coupé 🔇' : 'actif 🔊';
      await sendReply(jid, `🎙️ Audio de Sitri-Nel : ${current}\nUtilisation : Xaud on ou Xaud off`, message);
      return;
    }

    const off = value === 'off';
    await setAudioOff(jid, off);

    // Vérification : on relit le réglage enregistré avant de confirmer
    audioOffCache.delete(jid);
    if ((await isAudioOff(jid)) !== off) {
      await sendReply(jid, '⚠️ Je n’ai pas réussi à enregistrer ce réglage audio. Réessaie dans un instant.', message);
      return;
    }

    await sendReply(
      jid,
      off
        ? '🔇 𝗔𝗨𝗗𝗜𝗢 𝗖𝗢𝗨𝗣𝗘́\nJe ne fais plus aucun vocal ici : mes réponses partiront en texte.'
        : '🔊 𝗔𝗨𝗗𝗜𝗢 𝗥𝗘́𝗔𝗖𝗧𝗜𝗩𝗘́\nJe peux de nouveau répondre en vocal ici.',
      message
    );
  } catch (error) {
    logger.error({ err: error }, 'Xaud : échec du réglage audio.');
    await sendReply(jid, '⚠️ Impossible de modifier le réglage audio pour le moment.', message).catch(() => {});
  }
}

// ------------------------------------------------------------
// 18. MÉTADONNÉES ET PERMISSIONS WHATSAPP
// ------------------------------------------------------------

async function getGroupMetadata(groupJid) {
  if (!sock) throw new Error('Connexion WhatsApp indisponible.');
  return sock.groupMetadata(groupJid);
}

function sameParticipant(a, b) {
  if (!a || !b) return false;

  const first = normalizeJid(a);
  const second = normalizeJid(b);

  if (first === second) return true;

  const firstNumber = getNumber(first);
  const secondNumber = getNumber(second);

  return Boolean(firstNumber && secondNumber && firstNumber === secondNumber);
}

function isParticipantAdmin(metadata, jid) {
  const participants = metadata?.participants || [];

  return participants.some(item => {
    if (!item.admin) return false;

    return [item.id, item.jid, item.phoneNumber, item.lid].some(candidate =>
      sameParticipant(candidate, jid)
    );
  });
}

function isBotGroupAdmin(metadata) {
  return (
    isParticipantAdmin(metadata, botJid) ||
    (botLid ? isParticipantAdmin(metadata, botLid) : false)
  );
}

function isBotParticipant(jid) {
  return (
    sameParticipant(jid, botJid) ||
    (botLid ? sameParticipant(jid, botLid) : false)
  );
}

async function canUseOrdinaryGroupCommand(groupJid, sender) {
  if (isOwner(sender)) return true;

  const settings = await getGroupSettings(groupJid);
  if (!Number(settings.only_admin)) return true;

  const metadata = await getGroupMetadata(groupJid);
  return isParticipantAdmin(metadata, sender);
}

// ------------------------------------------------------------
// 18 bis. AIDES POUR XADD / XKICK
// ------------------------------------------------------------

function phoneCandidates(raw = '') {
  const digits = normalizeNumber(raw);

  if (!digits) return [];

  if (/^01\d{8}$/.test(digits)) return ['229' + digits, '229' + digits.slice(2)];
  if (/^2290\d{9}$/.test(digits)) return [digits, '229' + digits.slice(5)];
  if (/^229\d{8}$/.test(digits)) return [digits, '22901' + digits.slice(3)];
  if (/^\d{8}$/.test(digits)) return ['22901' + digits, '229' + digits];

  return [digits];
}

function getContextInfo(message) {
  const content = unwrapContent(message);
  if (!content) return null;

  const types = [
    'extendedTextMessage', 'imageMessage', 'videoMessage',
    'documentMessage', 'audioMessage', 'stickerMessage'
  ];

  for (const type of types) {
    if (content[type]?.contextInfo) return content[type].contextInfo;
  }

  return null;
}

function findGroupParticipant(metadata, jid) {
  return (
    (metadata?.participants || []).find(item =>
      [item.id, item.jid, item.phoneNumber, item.lid].some(candidate =>
        sameParticipant(candidate, jid)
      )
    ) || null
  );
}

function participantLabel(item) {
  const number = getNumber(item?.phoneNumber || item?.jid || item?.id || '');
  return number ? `+${number}` : 'ce membre';
}

function getKickTargetJid(message, args) {
  const context = getContextInfo(message);
  const mentioned = context?.mentionedJid?.[0];

  if (mentioned) return mentioned;
  if (context?.stanzaId && context?.participant) return context.participant;

  const candidate = phoneCandidates(args)[0];
  return candidate ? `${candidate}@s.whatsapp.net` : null;
}

// ------------------------------------------------------------
// 19. DÉLAI ANTI-SPAM PARTAGÉ POUR XTAG
// ------------------------------------------------------------

async function acquireTagCooldown(groupJid) {
  const now = Date.now();
  const cooldownMs = CONFIG.tagCooldown * 1000;

  const result = await db.execute({
    sql: `INSERT INTO group_tag_cooldowns (group_jid, last_tag)
          VALUES (?, ?)
          ON CONFLICT(group_jid) DO UPDATE SET
            last_tag = excluded.last_tag
          WHERE group_tag_cooldowns.last_tag <= ?
          RETURNING last_tag`,
    args: [groupJid, now, now - cooldownMs]
  });

  if (result.rows.length) {
    return { allowed: true, remaining: 0 };
  }

  const previous = await db.execute({
    sql: `SELECT last_tag FROM group_tag_cooldowns WHERE group_jid = ?`,
    args: [groupJid]
  });

  const lastTag = Number(previous.rows[0]?.last_tag || 0);

  return {
    allowed: false,
    remaining: Math.max(0, Math.ceil((cooldownMs - (now - lastTag)) / 1000))
  };
}

// ------------------------------------------------------------
// 20. COMMANDES DE GROUPE
// ------------------------------------------------------------

// ------------------------------------------------------------
// MODÉRATION DE GROUPE : Xmute, Xantilink, Xantispam, Xwelcome, Xgoodbye
// ------------------------------------------------------------
let groupFeatureTablesReady = false;
const groupFeatureCache = new Map(); // groupJid -> { value, at }
const groupMuteCache = new Map(); // groupJid -> { keys:Set, at }
const spamTracker = new Map(); // groupJid|membre -> { times, blockedUntil }
const moderationNoticeAt = new Map(); // groupJid -> dernier avertissement « je ne suis pas admin »
const linkWarnAt = new Map(); // groupJid|membre -> dernier avertissement lien

const GROUP_LINK_RE = /(?:https?:\/\/|www\.|chat\.whatsapp\.com\/|wa\.me\/|t\.me\/)\S+/i;

function jidDigits(jid = '') {
  return String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
}

async function ensureGroupFeatureTables() {
  if (groupFeatureTablesReady) return;
  await db.execute(
    `CREATE TABLE IF NOT EXISTS group_features (
       group_jid TEXT PRIMARY KEY,
       antilink INTEGER NOT NULL DEFAULT 0,
       antispam INTEGER NOT NULL DEFAULT 0,
       welcome INTEGER NOT NULL DEFAULT 0,
       goodbye INTEGER NOT NULL DEFAULT 0,
       updated_at INTEGER NOT NULL DEFAULT 0
     )`
  );
  await db.execute(
    `CREATE TABLE IF NOT EXISTS group_mutes (
       group_jid TEXT NOT NULL,
       member_key TEXT NOT NULL,
       created_at INTEGER NOT NULL DEFAULT 0,
       PRIMARY KEY (group_jid, member_key)
     )`
  );
  groupFeatureTablesReady = true;
}

async function getGroupFeatures(groupJid) {
  const cached = groupFeatureCache.get(groupJid);
  if (cached && Date.now() - cached.at < 60000) return cached.value;

  const value = { antilink: 0, antispam: 0, welcome: 0, goodbye: 0 };
  try {
    await ensureGroupFeatureTables();
    const res = await db.execute({
      sql: `SELECT antilink, antispam, welcome, goodbye FROM group_features WHERE group_jid = ?`,
      args: [groupJid]
    });
    const row = res.rows?.[0];
    if (row) for (const key of Object.keys(value)) value[key] = Number(row[key] || 0);
  } catch {}

  groupFeatureCache.set(groupJid, { value, at: Date.now() });
  return value;
}

async function setGroupFeature(groupJid, field, level) {
  if (!['antilink', 'antispam', 'welcome', 'goodbye'].includes(field)) throw new Error('réglage inconnu');
  await ensureGroupFeatureTables();
  await db.execute({
    sql: `INSERT INTO group_features (group_jid, ${field}, updated_at) VALUES (?, ?, ?)
          ON CONFLICT(group_jid) DO UPDATE SET ${field} = excluded.${field}, updated_at = excluded.updated_at`,
    args: [groupJid, level, Date.now()]
  });
  groupFeatureCache.delete(groupJid);
}

async function getGroupMutes(groupJid) {
  const cached = groupMuteCache.get(groupJid);
  if (cached && Date.now() - cached.at < 60000) return cached.keys;

  const keys = new Set();
  try {
    await ensureGroupFeatureTables();
    const res = await db.execute({ sql: `SELECT member_key FROM group_mutes WHERE group_jid = ?`, args: [groupJid] });
    for (const row of res.rows || []) keys.add(String(row.member_key));
  } catch {}

  groupMuteCache.set(groupJid, { keys, at: Date.now() });
  return keys;
}

async function setMuted(groupJid, memberKeys, muted) {
  await ensureGroupFeatureTables();
  for (const key of memberKeys) {
    if (muted) {
      await db.execute({
        sql: `INSERT OR REPLACE INTO group_mutes (group_jid, member_key, created_at) VALUES (?, ?, ?)`,
        args: [groupJid, key, Date.now()]
      });
    } else {
      await db.execute({ sql: `DELETE FROM group_mutes WHERE group_jid = ? AND member_key = ?`, args: [groupJid, key] });
    }
  }
  groupMuteCache.delete(groupJid);
}

function messageSenderDigits(message, sender) {
  const key = message?.key || {};
  return [...new Set([sender, key.participant, key.participantPn, key.participantAlt].map(jidDigits).filter(Boolean))];
}

// Antispam : 6 messages en 8 secondes = les messages du membre sont supprimés pendant 30 secondes
function registerSpam(groupJid, memberKey) {
  const now = Date.now();
  const id = `${groupJid}|${memberKey}`;
  const state = spamTracker.get(id) || { times: [], blockedUntil: 0 };

  state.times = state.times.filter(t => now - t < 8000);
  state.times.push(now);

  let result = false;
  if (now < state.blockedUntil) {
    result = 'blocked';
  } else if (state.times.length >= 6) {
    state.blockedUntil = now + 30000;
    result = 'trigger';
  }

  spamTracker.set(id, state);
  if (spamTracker.size > 2000) spamTracker.delete(spamTracker.keys().next().value);
  return result;
}

async function enforceGroupModeration(jid, message, sender, text) {
  try {
    if (!isGroupJid(jid) || message?.key?.fromMe || isOwnerMessage(message)) return false;

    const [features, mutes] = await Promise.all([getGroupFeatures(jid), getGroupMutes(jid)]);
    if (!features.antilink && !features.antispam && !mutes.size) return false;

    const ids = messageSenderDigits(message, sender);
    const muted = ids.some(digits => mutes.has(digits));
    const hasLink = Boolean(features.antilink) && GROUP_LINK_RE.test(String(text || ''));
    const spam = features.antispam && ids[0] ? registerSpam(jid, ids[0]) : false;

    if (!muted && !hasLink && !spam) return false;

    const metadata = await getGroupMetadata(jid);
    const member = findGroupParticipant(metadata, sender);
    if (member?.admin) return false; // les administrateurs ne sont jamais modérés

    if (!isBotGroupAdmin(metadata)) {
      const last = moderationNoticeAt.get(jid) || 0;
      if (Date.now() - last > 30 * 60 * 1000) {
        moderationNoticeAt.set(jid, Date.now());
        await sock.sendMessage(jid, {
          text: '⚠️ Je ne peux pas modérer ce groupe (suppression de messages, expulsion) tant que je ne suis pas administrateur.'
        });
      }
      return false;
    }

    await sock.sendMessage(jid, { delete: message.key });
    if (muted) return true; // silence total pour un membre muet

    const memberId = member?.id || member?.jid || sender;
    const mentionToken = `@${jidDigits(memberId)}`;

    if (hasLink) {
      if (features.antilink === 2) {
        try {
          await sock.groupParticipantsUpdate(jid, [memberId], 'remove');
          await sock.sendMessage(jid, { text: `🚫 ${mentionToken} a été expulsé : les liens sont interdits ici.`, mentions: [memberId] });
        } catch (error) {
          logger.warn({ error: error?.message }, 'Antilink : expulsion impossible.');
        }
      } else {
        const warnKey = `${jid}|${ids[0]}`;
        if (Date.now() - (linkWarnAt.get(warnKey) || 0) > 30000) {
          linkWarnAt.set(warnKey, Date.now());
          await sock.sendMessage(jid, { text: `⚠️ ${mentionToken}, les liens sont interdits dans ce groupe.`, mentions: [memberId] });
        }
      }
    } else if (spam === 'trigger') {
      await sock.sendMessage(jid, {
        text: `⚠️ ${mentionToken}, pas de spam : tes messages sont bloqués pendant 30 secondes.`,
        mentions: [memberId]
      });
    }

    return true;
  } catch (error) {
    logger.warn({ error: error?.message }, 'Modération de groupe : échec.');
    return false;
  }
}

// Bienvenue / au revoir quand quelqu'un rejoint ou quitte le groupe
async function handleGroupParticipantsUpdate(event) {
  try {
    const groupJid = event?.id;
    if (!isGroupJid(groupJid) || !['add', 'remove'].includes(event?.action)) return;

    const features = await getGroupFeatures(groupJid);
    const welcome = event.action === 'add' && features.welcome;
    const goodbye = event.action === 'remove' && features.goodbye;
    if (!welcome && !goodbye) return;

    const ids = (event.participants || [])
      .map(item => (typeof item === 'string' ? item : item?.id || item?.jid || ''))
      .filter(Boolean)
      .filter(id => !isBotParticipant(id));
    if (!ids.length) return;

    let meta = null;
    try {
      meta = await sock.groupMetadata(groupJid);
    } catch {}

    const groupName = meta?.subject || 'le groupe';
    const count = meta?.participants?.length || 0;
    const tokens = ids.map(id => `@${jidDigits(id)}`).join(' ');

    const text = welcome
      ? `👋 Bienvenue ${tokens} dans *${groupName}* !\n${count ? `Nous sommes maintenant ${count} membres. ` : ''}Présente-toi et respecte les règles du groupe.${getFestiveSeason() ? '\n🎄 Joyeuses fêtes à toi !' : ''}`
      : `👋 ${tokens} a quitté *${groupName}*. Bonne continuation !`;

    await sock.sendMessage(groupJid, { text, mentions: ids });
  } catch (error) {
    logger.warn({ error: error?.message }, 'Bienvenue / au revoir : échec.');
  }
}

// ------------------------------------------------------------
// XREMINI : amélioration d'une photo (agrandissement x2, netteté, débruitage léger)
// ------------------------------------------------------------
async function handleReminiCommand(jid, message) {
  let media = null;
  try {
    media = await downloadTargetMediaBuffer(message, 'image');
  } catch (error) {
    logger.warn({ error: error?.message }, 'Xremini : image illisible.');
  }

  if (!media?.buffer) {
    await sendReply(jid, '✨ Réponds à une photo avec Xremini, ou envoie la photo avec Xremini en légende.', message);
    return;
  }

  let ffmpegPath = null;
  try {
    const ffmpegStatic = await import('ffmpeg-static');
    ffmpegPath = ffmpegStatic.default || null;
  } catch {}

  if (!ffmpegPath) {
    await sendReply(jid, '⚠️ Xremini est indisponible : le module de traitement d’image (ffmpeg) est absent du serveur.', message);
    return;
  }

  await sendReply(jid, '✨ Amélioration de la photo en cours...', message);

  const dir = path.join(os.tmpdir(), 'sitri-nel-remini');
  fs.mkdirSync(dir, { recursive: true });
  const base = `remini_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const input = path.join(dir, `${base}_in`);
  const output = path.join(dir, `${base}_out.jpg`);

  try {
    fs.writeFileSync(input, media.buffer);

    const filters = [
      'scale=w=min(iw\\,1280):h=-2:flags=lanczos',
      'hqdn3d=1.5:1.5:5:5',
      'scale=iw*2:ih*2:flags=lanczos',
      'unsharp=5:5:1.1:5:5:0.0',
      'eq=contrast=1.05:saturation=1.08'
    ].join(',');

    await runBinary(ffmpegPath, ['-y', '-i', input, '-frames:v', '1', '-vf', filters, '-q:v', '2', output], {
      timeout: 60000
    });

    const out = fs.readFileSync(output);
    if (!out.length || out.length > CONFIG.maxMediaBytes) {
      await sendReply(jid, '⚠️ La photo améliorée est trop lourde pour WhatsApp. Essaie avec une image plus petite.', message);
      return;
    }

    await sock.sendMessage(
      jid,
      { image: out, caption: `✨ Photo améliorée (agrandie x2, plus nette)\n\n${SIGNATURE}` },
      { quoted: message }
    );
  } catch (error) {
    logger.warn({ error: error?.message }, 'Xremini : échec du traitement.');
    await sendReply(jid, '⚠️ Je n’ai pas pu traiter cette image (format non pris en charge ?).', message);
  } finally {
    for (const file of [input, output]) {
      try {
        fs.unlinkSync(file);
      } catch {}
    }
  }
}

// ------------------------------------------------------------
// XGPT / XDEEPSEEK / XGEMINI : autres modèles d'IA (les noms indiquent le vrai modèle utilisé)
// ------------------------------------------------------------
async function askOpenRouterDeepseek(system, question) {
  if (!CONFIG.openrouterKey) throw new Error('clé OpenRouter absente');

  const models = (await listOpenRouterTextModels()).filter(id => /deepseek/i.test(id)).slice(0, 3);
  if (!models.length) throw new Error('aucun modèle DeepSeek gratuit disponible pour le moment');

  let lastError = null;
  for (const model of models) {
    try {
      const res = await axios.post(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          model,
          messages: [
            { role: 'system', content: system },
            { role: 'user', content: question }
          ],
          temperature: 0.5,
          max_tokens: 900
        },
        {
          headers: { Authorization: `Bearer ${CONFIG.openrouterKey}`, 'Content-Type': 'application/json', 'X-Title': 'Sitri-Nel' },
          timeout: 90000
        }
      );
      if (res.data?.error) throw new Error(String(res.data.error.message || 'erreur OpenRouter'));
      const out = String(res.data?.choices?.[0]?.message?.content || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .trim();
      if (out) return { text: out, model };
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('DeepSeek indisponible');
}

async function handleModelCommand(jid, message, command, args) {
  const question = String(args || '').trim() || getQuotedText(message);
  const names = { gpt: 'GPT-OSS', deepseek: 'DeepSeek', gemini: 'Gemini' };

  if (!question) {
    await sendReply(jid, `🤖 Utilisation : X${command} ta question  (ou réponds à un message avec X${command})`, message);
    return;
  }

  const system =
    `Tu réponds dans la langue de la question (français par défaut), de façon claire et concise, ` +
    `en moins de 1500 caractères, pour une lecture sur téléphone. Nous sommes le ${getBeninClockText()} (heure du Bénin).`;

  try {
    let answer = '';
    let label = names[command];

    if (command === 'gpt') {
      if (!CONFIG.groqKey) throw new Error('clé Groq absente');
      answer = await groqChat(
        [
          { role: 'system', content: system },
          { role: 'user', content: question }
        ],
        { model: 'openai/gpt-oss-120b', maxTokens: 900, temperature: 0.5 }
      );
      label = `GPT-OSS (${CONFIG.groqModel}, modèle ouvert d'OpenAI via Groq)`;
    } else if (command === 'deepseek') {
      const result = await askOpenRouterDeepseek(system, question);
      answer = result.text;
      label = `DeepSeek (${result.model}, via OpenRouter)`;
    } else {
      if (!CONFIG.geminiKey) throw new Error('clé Gemini absente');
      answer = await geminiGenerate([{ text: `${system}\n\nQuestion : ${question}` }], {
        json: false,
        maxTokens: 900,
        temperature: 0.5
      });
      label = `Gemini (${lastGeminiModel || 'Google'})`;
    }

    await sendReply(jid, `🤖 ${label}\n\n${String(answer).slice(0, 3500)}\n\n${SIGNATURE}`, message);
  } catch (error) {
    logger.warn({ error: describeApiError(error), command }, 'Modèle IA indisponible.');
    await sendReply(
      jid,
      `⚠️ ${names[command]} est indisponible pour le moment (${describeApiError(error)}).\nEssaie une autre commande : Xgpt, Xdeepseek ou Xgemini.`,
      message
    );
  }
}

async function handleGroupCommand(jid, message, sender, command, args) {
  if (!isGroupJid(jid)) return false;

  const groupCommands = [
    'onlyadmin', 'xonlyadmin', 'aud', 'audio', 'mute', 'unmute', 'antilink', 'antispam', 'welcome', 'goodbye', 'tag', 'tagall', 'htag', 'hidetag',
    'kick', 'add', 'annonce', 'clear'
  ];

  if (!groupCommands.includes(command)) return false;

  const owner = isOwner(sender);
  let metadata;

  try {
    metadata = await getGroupMetadata(jid);
  } catch (error) {
    logger.error({ err: error }, 'Impossible de récupérer les informations du groupe.');
    await sendReply(jid, 'Impossible de vérifier les permissions du groupe actuellement.', message);
    return true;
  }

  const senderIsAdmin = owner || isParticipantAdmin(metadata, sender);
  const botIsAdmin = isBotGroupAdmin(metadata);

  if (command === 'onlyadmin') {
    if (!senderIsAdmin) {
      await sendReply(jid, '⛔ Cette commande est réservée au propriétaire et aux administrateurs.', message);
      return true;
    }

    const value = String(args || '').trim().toLowerCase();
    if (!['on', 'off'].includes(value)) {
      await sendReply(jid, 'Utilisation : Xonlyadmin on ou Xonlyadmin off', message);
      return true;
    }

    const enabled = value === 'on';
    await setOnlyAdmin(jid, enabled);

    await sendReply(
      jid,
      enabled
        ? '🔐 𝗠𝗢𝗗𝗘 𝗔𝗗𝗠𝗜𝗡𝗜𝗦𝗧𝗥𝗔𝗧𝗘𝗨𝗥𝗦 𝗔𝗖𝗧𝗜𝗩𝗘́\nSeuls le propriétaire et les administrateurs peuvent utiliser les commandes ou m’interpeller ("Sitri-Nel") dans ce groupe.'
        : '🔓 𝗠𝗢𝗗𝗘 𝗔𝗗𝗠𝗜𝗡𝗜𝗦𝗧𝗥𝗔𝗧𝗘𝗨𝗥𝗦 𝗗𝗘́𝗦𝗔𝗖𝗧𝗜𝗩𝗘́\nLes membres peuvent de nouveau utiliser les commandes ordinaires.',
      message
    );
    return true;
  }

  if (command === 'aud' || command === 'audio') {
    if (!senderIsAdmin) {
      await sendReply(jid, '⛔ Cette commande est réservée au propriétaire et aux administrateurs.', message);
      return true;
    }

    await handleAudioToggle(jid, message, args);
    return true;
  }

  if (command === 'mute' || command === 'unmute') {
    if (!senderIsAdmin) {
      await sendReply(jid, '⛔ Cette commande est réservée au propriétaire et aux administrateurs.', message);
      return true;
    }

    const rawTarget = getKickTargetJid(message, args);
    if (!rawTarget) {
      await sendReply(jid, `Réponds au message de la personne, mentionne-la (@) ou écris son numéro : X${command} 229XXXXXXXXXX`, message);
      return true;
    }

    const resolved = await resolvePhoneJid(rawTarget, jid);
    const member = findGroupParticipant(metadata, rawTarget) || findGroupParticipant(metadata, resolved);

    if (command === 'mute') {
      const memberId = member?.id || member?.jid || rawTarget;
      if (isBotParticipant(memberId) || isOwner(memberId) || isOwner(member?.phoneNumber || '') || member?.admin) {
        await sendReply(jid, '⛔ Impossible de rendre muet le propriétaire, le bot ou un administrateur.', message);
        return true;
      }
    }

    const keys = [
      ...new Set(
        [rawTarget, resolved, member?.id, member?.jid, member?.lid, member?.phoneNumber].map(jidDigits).filter(Boolean)
      )
    ];
    if (!keys.length) {
      await sendReply(jid, 'Je n’arrive pas à identifier cette personne.', message);
      return true;
    }

    await setMuted(jid, keys, command === 'mute');
    const label = member ? participantLabel(member) : `+${keys[0]}`;

    await sendReply(
      jid,
      command === 'mute'
        ? `🔇 ${label} est réduit au silence : ses messages seront supprimés.` +
            (isBotGroupAdmin(metadata) ? '' : '\n⚠️ Je dois être administrateur du groupe pour supprimer ses messages.')
        : `🔊 ${label} peut de nouveau écrire dans le groupe.`,
      message
    );
    return true;
  }

  if (['antilink', 'antispam', 'welcome', 'goodbye'].includes(command)) {
    if (!senderIsAdmin) {
      await sendReply(jid, '⛔ Cette commande est réservée au propriétaire et aux administrateurs.', message);
      return true;
    }

    const value = String(args || '').trim().toLowerCase();
    const allowed = command === 'antilink' ? ['on', 'kick', 'off'] : ['on', 'off'];
    const features = await getGroupFeatures(jid);

    if (!allowed.includes(value)) {
      const state = features[command] === 2 ? 'actif (expulsion)' : features[command] ? 'actif' : 'désactivé';
      await sendReply(jid, `⚙️ X${command} : ${state}\nUtilisation : X${command} ${allowed.join(' / ')}`, message);
      return true;
    }

    const level = value === 'off' ? 0 : value === 'kick' ? 2 : 1;
    try {
      await setGroupFeature(jid, command, level);
    } catch (error) {
      logger.error({ err: error }, `X${command} : réglage impossible.`);
      await sendReply(jid, '⚠️ Je n’ai pas réussi à enregistrer ce réglage. Réessaie dans un instant.', message);
      return true;
    }

    const texts = {
      antilink: [
        '🔗 Antilink désactivé.',
        '🔗 Antilink activé : les liens postés par les membres seront supprimés avec un avertissement.',
        '🔗 Antilink activé en mode expulsion : lien posté = message supprimé et membre expulsé.'
      ],
      antispam: ['🛡️ Antispam désactivé.', '🛡️ Antispam activé : 6 messages en 8 secondes = messages supprimés pendant 30 secondes.'],
      welcome: ['👋 Message de bienvenue désactivé.', '👋 Message de bienvenue activé.'],
      goodbye: ['👋 Message d’au revoir désactivé.', '👋 Message d’au revoir activé.']
    };

    const needsAdmin = ['antilink', 'antispam'].includes(command) && level > 0 && !isBotGroupAdmin(metadata);
    await sendReply(
      jid,
      texts[command][level] + (needsAdmin ? '\n⚠️ Je dois être administrateur du groupe pour supprimer des messages.' : ''),
      message
    );
    return true;
  }

  // XTAG : mention discrète de tous les membres.
  // Chaque membre reçoit la notification « on t'a mentionné », mais la liste des @ n'apparaît pas :
  // dans le groupe on voit seulement « xtag » (ou le texte donné après la commande).
  if (command === 'tag' || command === 'tagall' || command === 'htag' || command === 'hidetag') {
    const quoted = getQuotedMessage(message);
    const quotedText = getQuotedText(message);
    const note = String(args || '').trim();
    const repostsQuotedText = command === 'htag' || command === 'hidetag';

    const mentions = [
      ...new Set(
        (metadata.participants || [])
          .map(item => item.id || item.jid)
          .filter(Boolean)
          .filter(participant => !isBotParticipant(participant))
      )
    ];

    if (!mentions.length) {
      await sendReply(jid, 'Aucun membre à mentionner.', message);
      return true;
    }

    const cooldown = await acquireTagCooldown(jid);

    if (!cooldown.allowed) {
      await sendReply(
        jid,
        `⏳ 𝗔𝗡𝗧𝗜-𝗦𝗣𝗔𝗠 𝗔𝗖𝗧𝗜𝗙\nUne mention collective vient déjà d'être effectuée.\n\nNouvelle utilisation possible dans : ${formatDuration(cooldown.remaining)}.\n\nLe délai est partagé par tous les membres du groupe.`,
        message
      );
      return true;
    }

    const bodyText = note || (repostsQuotedText ? quotedText : '') || 'xtag';

    const sendOptions = quoted?.stanzaId
      ? {
          quoted: {
            key: {
              remoteJid: jid,
              fromMe: isBotParticipant(quoted.participant),
              id: quoted.stanzaId,
              participant: quoted.participant
            },
            message: quoted.quotedMessage || { conversation: quotedText || '' }
          }
        }
      : {};

    // Réaction 🛜 sous la commande (👥 si WhatsApp refuse cet émoji)
    if (!(await reactToMessage(jid, message, '🛜'))) {
      await reactToMessage(jid, message, '👥');
    }

    // Modes (variable XTAG_MODE) :
    //  - send (défaut) : un nouveau message avec les mentions cachées, sans liste de @.
    //  - edit : GHOST MENTION. Ton message « xtag » est modifié pour contenir les mentions cachées
    //    (aucun message en plus, mais à vérifier : la notification n'est pas garantie).
    //  - fold : nouveau message, liste des @ repliée derrière « Lire la suite ».
    const rawMode = cleanEnv(process.env.XTAG_MODE).toLowerCase();
    const mode = rawMode === 'fold' ? 'fold' : rawMode === 'edit' ? 'edit' : 'send';
    const ghostEdit = mode === 'edit' && !repostsQuotedText && Boolean(message?.key?.fromMe);

    try {
      let done = false;

      if (ghostEdit) {
        try {
          await sock.sendMessage(jid, {
            text: extractText(message) || 'xtag',
            mentions,
            edit: message.key,
            __raw: true
          });
          done = true;
        } catch (error) {
          logger.warn({ error: error?.message }, 'Xtag : modification impossible, envoi d’un message à la place.');
        }
      }

      if (!done) {
        const readMore = String.fromCharCode(8206).repeat(4001);
        const tokens = mentions.map(participant => `@${normalizeNumber(participant)}`).join(' ');
        const finalText = mode === 'fold' ? `${bodyText}${readMore}\n${tokens}` : bodyText;

        await sock.sendMessage(jid, { text: finalText, mentions, __raw: true }, sendOptions);
      }
    } catch (error) {
      logger.error({ err: error }, 'Échec de la mention collective.');
      await sendReply(jid, 'La mention collective a échoué. Vérifie les permissions du groupe.', message);
    }

    return true;
  }

  const settings = await getGroupSettings(jid);

  if (Number(settings.only_admin) && !senderIsAdmin) {
    await sendReply(jid, '🔒 Cette commande est réservée aux administrateurs du groupe.', message);
    return true;
  }

  if (!senderIsAdmin) {
    await sendReply(jid, '⛔ Autorisation refusée. Cette commande est réservée aux administrateurs et au propriétaire.', message);
    return true;
  }

  if (!botIsAdmin) {
    logger.warn({ botJid, botLid }, 'Diagnostic : le compte du bot n’est pas reconnu comme admin, tentative quand même.');
  }

  if (command === 'kick') {
    const targetJid = getKickTargetJid(message, args);

    if (!targetJid) {
      await sendReply(
        jid,
        'Réponds au message de la personne, ou mentionne-la (@), ou écris son numéro : Xkick 229XXXXXXXXXX',
        message
      );
      return true;
    }

    const candidates = getContextInfo(message)?.mentionedJid?.length || getContextInfo(message)?.stanzaId
      ? [targetJid]
      : phoneCandidates(args).map(number => `${number}@s.whatsapp.net`);

    const member = candidates
      .map(candidate => findGroupParticipant(metadata, candidate))
      .find(Boolean);

    if (!member) {
      await sendReply(jid, 'Cette personne n’est pas dans le groupe.', message);
      return true;
    }

    const memberId = member.id || member.jid;

    if (
      isBotParticipant(memberId) ||
      isOwner(memberId) ||
      isOwner(member.phoneNumber || '') ||
      member.admin
    ) {
      await sendReply(
        jid,
        '⛔ Cette personne ne peut pas être expulsée par cette commande (propriétaire ou administrateur).',
        message
      );
      return true;
    }

    try {
      const result = await sock.groupParticipantsUpdate(jid, [memberId], 'remove');
      const status = String(result?.[0]?.status || '200');

      if (status === '200') {
        await sendReply(jid, `✅ ${participantLabel(member)} a été expulsé du groupe.`, message);
      } else if (status === '403' || status === '401') {
        await sendReply(
          jid,
          `WhatsApp a refusé (code ${status}) : ce compte n’est pas administrateur du groupe, ou la personne est protégée.`,
          message
        );
      } else {
        await sendReply(jid, `L’expulsion n’a pas abouti (code WhatsApp ${status}).`, message);
      }
    } catch (error) {
      logger.error({ err: error, memberId }, 'Erreur Xkick');
      await sendReply(jid, `Impossible d’expulser ce membre. Détail : ${error?.message || 'erreur inconnue'}.`, message);
    }

    return true;
  }

  if (command === 'add') {
    const candidates = phoneCandidates(args);

    if (!candidates.length || candidates.some(number => number.length < 8 || number.length > 15)) {
      await sendReply(jid, 'Utilisation : Xadd 229XXXXXXXXXX (ou 01XXXXXXXX pour le Bénin)', message);
      return true;
    }

    let targetJid = null;

    try {
      const checks = await sock.onWhatsApp(
        ...candidates.map(number => `${number}@s.whatsapp.net`)
      );

      targetJid = (checks || []).find(item => item?.exists)?.jid || null;

      if (!targetJid) {
        await sendReply(
          jid,
          'Ce numéro n’est pas sur WhatsApp. Vérifie-le (exemple : Xadd 2290143420472).',
          message
        );
        return true;
      }
    } catch (error) {
      logger.warn({ err: error }, 'Vérification du numéro impossible, essai direct.');
      targetJid = `${candidates[0]}@s.whatsapp.net`;
    }

    if (findGroupParticipant(metadata, targetJid)) {
      await sendReply(jid, 'Cette personne est déjà dans le groupe.', message);
      return true;
    }

    try {
      const result = await sock.groupParticipantsUpdate(jid, [targetJid], 'add');
      const status = String(result?.[0]?.status || '');

      if (status === '200') {
        await sendReply(jid, `✅ +${getNumber(targetJid)} a été ajouté au groupe.`, message);
      } else if (status === '409') {
        await sendReply(jid, 'Cette personne est déjà dans le groupe.', message);
      } else if (status === '408') {
        await sendReply(
          jid,
          'Cette personne a quitté le groupe récemment : WhatsApp bloque un nouvel ajout pendant un moment.',
          message
        );
      } else if (status === '403' || status === '401') {
        try {
          const code = await sock.groupInviteCode(jid);

          await sock.sendMessage(targetJid, {
            text:
              `📩 𝗜𝗡𝗩𝗜𝗧𝗔𝗧𝗜𝗢𝗡\n\nTu es invité à rejoindre le groupe :\n` +
              `https://chat.whatsapp.com/${code}\n\n${SIGNATURE}`
          });

          await sendReply(
            jid,
            `📩 +${getNumber(targetJid)} ne peut pas être ajouté directement (confidentialité). Une invitation lui a été envoyée en privé.`,
            message
          );
        } catch (inviteError) {
          logger.warn({ err: inviteError }, 'Envoi de l’invitation impossible.');
          await sendReply(
            jid,
            'Ses paramètres de confidentialité empêchent l’ajout, et l’invitation n’a pas pu être envoyée. Partage-lui le lien du groupe manuellement.',
            message
          );
        }
      } else {
        await sendReply(jid, `L’ajout n’a pas abouti (code WhatsApp ${status || 'inconnu'}).`, message);
      }
    } catch (error) {
      logger.warn({ err: error }, 'Échec de Xadd');
      const reason = String(error?.message || 'erreur inconnue');
      await sendReply(
        jid,
        /not-authorized|forbidden/i.test(reason)
          ? '⛔ WhatsApp refuse l’ajout : le numéro du bot n’est pas administrateur de ce groupe. Nomme-le admin, puis réessaie.'
          : `Impossible d’ajouter ce numéro. Détail : ${reason}.`,
        message
      );
    }

    return true;
  }

  if (command === 'annonce') {
    const announcement = String(args || '').trim();

    if (!announcement) {
      await sendReply(jid, 'Utilisation : Xannonce Votre annonce ici', message);
      return true;
    }

    const everyone = (metadata.participants || [])
      .map(item => item.id || item.jid)
      .filter(Boolean)
      .filter(participant => !isBotParticipant(participant));

    await sock.sendMessage(
      jid,
      {
        text: `📢 𝗔𝗡𝗡𝗢𝗡𝗖𝗘 𝗢𝗙𝗙𝗜𝗖𝗜𝗘𝗟𝗟𝗘\n\n${announcement}\n\n${SIGNATURE}`,
        mentions: everyone
      },
      { quoted: message }
    );

    return true;
  }

  if (command === 'clear') {
    const quoted = getQuotedMessage(message);

    if (!quoted?.stanzaId) {
      await sendReply(jid, 'Réponds à un message envoyé par Sitri-Nel pour le supprimer.', message);
      return true;
    }

    if (!isBotParticipant(quoted.participant)) {
      await sendReply(
        jid,
        'Pour des raisons de permissions WhatsApp, Xclear ne supprime ici que les messages envoyés par Sitri-Nel.',
        message
      );
      return true;
    }

    try {
      await sock.sendMessage(jid, {
        delete: {
          remoteJid: jid,
          fromMe: true,
          id: quoted.stanzaId
        }
      });

      await sendReply(jid, '🧹 Message de Sitri-Nel supprimé.', message);
    } catch (error) {
      logger.error({ err: error }, 'Erreur Xclear');
      await sendReply(jid, 'Impossible de supprimer ce message.', message);
    }

    return true;
  }

  return false;
}

// ------------------------------------------------------------
// 21. UTILISATEURS, XCOINS ET XP
// ------------------------------------------------------------

async function ensureUser(jid) {
  if (!jid) throw new Error('Identifiant utilisateur manquant.');

  await db.execute({
    sql: `INSERT OR IGNORE INTO users (jid, coins, xp, last_daily, created_at)
          VALUES (?, 0, 0, 0, ?)`,
    args: [jid, Date.now()]
  });
}

async function getUser(jid) {
  await ensureUser(jid);

  const result = await db.execute({
    sql: `SELECT jid, coins, xp, last_daily, created_at
          FROM users WHERE jid = ?`,
    args: [jid]
  });

  if (!result.rows.length) {
    throw new Error('Utilisateur introuvable dans la base de données.');
  }

  return result.rows[0];
}

async function addRewards(jid, coins = 0, xp = 0) {
  await ensureUser(jid);

  const safeCoins = Math.max(0, Math.floor(Number(coins) || 0));
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));

  await db.execute({
    sql: `UPDATE users SET coins = coins + ?, xp = xp + ? WHERE jid = ?`,
    args: [safeCoins, safeXp, jid]
  });

  return getUser(jid);
}

// Niveau dérivé de l'XP existante : le coût du niveau L est L × 100 XP.
// Les seuils sont cumulatifs : niveau 1 = 0 XP, niveau 2 = 100 XP, niveau 3 = 300 XP, etc.
function getLevelFromXp(xp) {
  const safeXp = Math.max(0, Math.floor(Number(xp) || 0));
  return Math.max(1, Math.floor((1 + Math.sqrt(1 + safeXp / 12.5)) / 2));
}

function getXpBoundsForLevel(level) {
  const safeLevel = Math.max(1, Math.floor(Number(level) || 1));
  return {
    currentLevelXp: 50 * (safeLevel - 1) * safeLevel,
    nextLevelXp: 50 * safeLevel * (safeLevel + 1)
  };
}

function getRank(xp) {
  xp = Number(xp) || 0;

  if (xp >= 10000) return 'Rang S';
  if (xp >= 5000) return 'Rang A';
  if (xp >= 2500) return 'Rang B';
  if (xp >= 1000) return 'Rang C';
  if (xp >= 300) return 'Rang D';

  return 'Rang E';
}

function getNextRank(xp) {
  const ranks = [
    { xp: 300, name: 'Rang D' },
    { xp: 1000, name: 'Rang C' },
    { xp: 2500, name: 'Rang B' },
    { xp: 5000, name: 'Rang A' },
    { xp: 10000, name: 'Rang S' }
  ];

  return ranks.find(rank => xp < rank.xp) || null;
}

async function dailyReward(jid) {
  await ensureUser(jid);

  const now = Date.now();
  const cooldown = 24 * 60 * 60 * 1000;

  const result = await db.execute({
    sql: `UPDATE users
          SET coins = coins + 350, xp = xp + 25, last_daily = ?
          WHERE jid = ? AND last_daily <= ?
          RETURNING coins, xp, last_daily`,
    args: [now, jid, now - cooldown]
  });

  if (result.rows.length) {
    const user = result.rows[0];

    return {
      success: true,
      coins: Number(user.coins),
      xp: Number(user.xp),
      message:
        '╭━━〔 🎁 𝗗𝗔𝗜𝗟𝗬 𝗥𝗘𝗪𝗔𝗥𝗗 〕━━╮\n\n' +
        '       +350 XCoins 💰\n' +
        '       +25 XP ⭐\n\n' +
        'Ta récompense a été créditée.\n' +
        'Reviens dans 24 heures pour la prochaine.\n\n' +
        '╰━━━━━━━━━━━━━━━━━━━━━━╯\n\n' +
        SIGNATURE
    };
  }

  const user = await getUser(jid);
  const remaining = Math.max(0, cooldown - (now - Number(user.last_daily)));

  return {
    success: false,
    remaining: Math.ceil(remaining / 1000),
    message:
      '╭━━〔 ⏳ 𝗗𝗔𝗜𝗟𝗬 𝗟𝗢𝗖𝗞 〕━━╮\n\n' +
      `Prochaine récompense dans :\n${formatDuration(Math.ceil(remaining / 1000))}\n\n` +
      'La patience fait aussi partie du jeu.\n\n' +
      '╰━━━━━━━━━━━━━━━━━━━━━━╯\n\n' +
      SIGNATURE
  };
}

async function getProfileText(jid, displayName = 'Utilisateur') {
  const user = await getUser(jid);

  const xp = Number(user.xp);
  const coins = Number(user.coins);
  const nextRank = getNextRank(xp);

  const progress = nextRank
    ? `${xp} / ${nextRank.xp} XP`
    : `${xp} XP — rang maximal`;

  return `
╭━━〔 👤 𝗨𝗦𝗘𝗥 𝗣𝗥𝗢𝗙𝗜𝗟𝗘 〕━━╮

Nom : ${displayName}

Rang : ${getRank(xp)}

💰 XCoins : ${coins}
⭐ XP : ${xp}

📈 Progression :
${progress}

🧬 Données enregistrées dans la base.

╰━━━━━━━━━━━━━━━━━━━━━━╯

${SIGNATURE}
`;
}

async function getLeaderboard(limit = 10) {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(Number(limit) || 10)));

  const result = await db.execute({
    sql: `SELECT jid, coins, xp FROM users
          ORDER BY xp DESC, coins DESC, jid ASC LIMIT ?`,
    args: [safeLimit]
  });

  return result.rows;
}

async function getRankText(jid) {
  const user = await getUser(jid);

  const xp = Number(user.xp);
  const next = getNextRank(xp);

  const leaderboard = await getLeaderboard(50);
  const position = leaderboard.findIndex(item => item.jid === jid);

  return `
╭━━〔 🏆 𝗫𝗥𝗔𝗡𝗞 〕━━╮

Rang : ${getRank(xp)}
XP : ${xp}

Classement : ${position >= 0 ? `#${position + 1}` : 'Non classé'}

${
  next
    ? `Prochain rang : ${next.name}\nXP nécessaire : ${next.xp - xp}`
    : '👑 Rang maximal atteint : Rang S'
}

╰━━━━━━━━━━━━━━━━━━━━━━╯

${SIGNATURE}
`;
}


// ------------------------------------------------------------
// 21 bis. CARTE NUMÉRIQUE PROFIL / XP / XRANK (RAILWAY READY)
// ------------------------------------------------------------

function drawRoundRect(ctx, x, y, width, height, radius) {
  const r = Math.min(radius, width / 2, height / 2);
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + width - r, y);
  ctx.quadraticCurveTo(x + width, y, x + width, y + r);
  ctx.lineTo(x + width, y + height - r);
  ctx.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  ctx.lineTo(x + r, y + height);
  ctx.quadraticCurveTo(x, y + height, x, y + height - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

const BITMAP_FONT_5X7 = {
  A: ['01110','10001','10001','11111','10001','10001','10001'],
  B: ['11110','10001','10001','11110','10001','10001','11110'],
  C: ['01111','10000','10000','10000','10000','10000','01111'],
  D: ['11110','10001','10001','10001','10001','10001','11110'],
  E: ['11111','10000','10000','11110','10000','10000','11111'],
  F: ['11111','10000','10000','11110','10000','10000','10000'],
  G: ['01111','10000','10000','10111','10001','10001','01111'],
  H: ['10001','10001','10001','11111','10001','10001','10001'],
  I: ['11111','00100','00100','00100','00100','00100','11111'],
  J: ['00111','00010','00010','00010','10010','10010','01100'],
  K: ['10001','10010','10100','11000','10100','10010','10001'],
  L: ['10000','10000','10000','10000','10000','10000','11111'],
  M: ['10001','11011','10101','10101','10001','10001','10001'],
  N: ['10001','11001','10101','10011','10001','10001','10001'],
  O: ['01110','10001','10001','10001','10001','10001','01110'],
  P: ['11110','10001','10001','11110','10000','10000','10000'],
  Q: ['01110','10001','10001','10001','10101','10010','01101'],
  R: ['11110','10001','10001','11110','10100','10010','10001'],
  S: ['01111','10000','10000','01110','00001','00001','11110'],
  T: ['11111','00100','00100','00100','00100','00100','00100'],
  U: ['10001','10001','10001','10001','10001','10001','01110'],
  V: ['10001','10001','10001','10001','10001','01010','00100'],
  W: ['10001','10001','10001','10101','10101','11011','10001'],
  X: ['10001','10001','01010','00100','01010','10001','10001'],
  Y: ['10001','10001','01010','00100','00100','00100','00100'],
  Z: ['11111','00001','00010','00100','01000','10000','11111'],
  '0': ['01110','10011','10101','10101','11001','10001','01110'],
  '1': ['00100','01100','00100','00100','00100','00100','01110'],
  '2': ['01110','10001','00001','00110','01000','10000','11111'],
  '3': ['11110','00001','00001','01110','00001','00001','11110'],
  '4': ['00010','00110','01010','10010','11111','00010','00010'],
  '5': ['11111','10000','11110','00001','00001','10001','01110'],
  '6': ['01110','10000','10000','11110','10001','10001','01110'],
  '7': ['11111','00001','00010','00100','01000','01000','01000'],
  '8': ['01110','10001','10001','01110','10001','10001','01110'],
  '9': ['01110','10001','10001','01111','00001','00001','01110'],
  ':': ['00000','00100','00100','00000','00100','00100','00000'],
  '/': ['00001','00010','00010','00100','01000','01000','10000'],
  '#': ['01010','11111','01010','01010','11111','01010','00000'],
  '-': ['00000','00000','00000','11111','00000','00000','00000'],
  '.': ['00000','00000','00000','00000','00000','01100','01100'],
  '•': ['00000','00000','01100','01100','00000','00000','00000'],
  ' ': ['00000','00000','00000','00000','00000','00000','00000']
};

function drawBitmapText(raw, width, height, text, startX, startY, scale, color) {
  const clean = String(text || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toUpperCase();
  let cursorX = startX;
  for (const ch of clean) {
    const glyph = BITMAP_FONT_5X7[ch] || BITMAP_FONT_5X7['-'];
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 5; col++) {
        if (glyph[row][col] === '1') {
          for (let dy = 0; dy < scale; dy++) {
            for (let dx = 0; dx < scale; dx++) {
              const px = cursorX + col * scale + dx;
              const py = startY + row * scale + dy;
              if (px >= 0 && px < width && py >= 0 && py < height) {
                const idx = py * (width * 4 + 1) + 1 + px * 4;
                raw[idx] = color[0];
                raw[idx + 1] = color[1];
                raw[idx + 2] = color[2];
                raw[idx + 3] = 255;
              }
            }
          }
        }
      }
    }
    cursorX += 6 * scale;
  }
}

function buildFallbackMiniCardPng({ username, level, xp, currentLevelXp, nextLevelXp, coins, rankLabel, position, totalUsers, mode }) {
  const width = 640;
  const height = 220;
  const raw = Buffer.alloc((width * 4 + 1) * height);

  const span = Math.max(Number(nextLevelXp || 100) - Number(currentLevelXp || 0), 1);
  const progress = Math.min(Math.max((Number(xp || 0) - Number(currentLevelXp || 0)) / span, 0), 1);

  const barX1 = 175;
  const barX2 = 605;
  const barY1 = 136;
  const barY2 = 158;
  const barFillX = Math.round(barX1 + (barX2 - barX1) * progress);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (width * 4 + 1);
    raw[rowStart] = 0;

    for (let x = 0; x < width; x++) {
      const idx = rowStart + 1 + x * 4;
      let r = Math.round(10 + (x / width) * 18);
      let g = Math.round(14 + (y / height) * 16);
      let b = Math.round(36 + (x / width) * 32);

      if (x < 4 || x >= width - 4 || y < 4 || y >= height - 4) {
        r = 56;
        g = 189;
        b = 248;
      }

      const dx = x - 92;
      const dy = y - 110;
      const distSq = dx * dx + dy * dy;
      if (distSq <= 56 * 56 && distSq >= 50 * 50) {
        r = 192;
        g = 132;
        b = 252;
      } else if (distSq < 50 * 50) {
        r = 30;
        g = 41;
        b = 59;
      }

      if (x >= barX1 && x <= barX2 && y >= barY1 && y <= barY2) {
        if (x <= barFillX) {
          r = 56;
          g = 189;
          b = 248;
        } else {
          r = 30;
          g = 41;
          b = 59;
        }
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = 255;
    }
  }

  const initial = String(username || 'U').replace(/[^A-Za-z0-9]/g, '').charAt(0) || 'S';
  drawBitmapText(raw, width, height, initial, 78, 88, 6, [248, 250, 252]);

  const cleanName = String(username || 'JOUEUR').replace(/[^ -~]/g, '').trim().slice(0, 14) || 'JOUEUR';
  const cleanRank = String(rankLabel || 'NOVICE').replace(/[^ -~]/g, '').trim().slice(0, 12) || 'NOVICE';

  drawBitmapText(raw, width, height, cleanName, 175, 34, 3, [248, 250, 252]);
  drawBitmapText(raw, width, height, `LVL ${level}`, 485, 34, 3, [56, 189, 248]);
  drawBitmapText(raw, width, height, `${cleanRank} • ${String(mode || 'PROFIL').toUpperCase()}`, 175, 68, 2, [192, 132, 252]);
  drawBitmapText(raw, width, height, `RANK ${position > 0 ? `#${position}/${Math.max(totalUsers, 1)}` : 'N/C'}`, 475, 68, 2, [148, 163, 184]);
  drawBitmapText(raw, width, height, `XP: ${xp}/${nextLevelXp}`, 175, 106, 2, [226, 232, 240]);
  drawBitmapText(raw, width, height, `COINS: ${coins}`, 435, 106, 2, [251, 191, 36]);
  drawBitmapText(raw, width, height, 'SITRI-NEL • MINI-CARTE', 175, 176, 2, [100, 116, 139]);

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c;
  }
  const crc32 = buf => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, data) => {
    const t = Buffer.from(type, 'ascii');
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([t, data])), 0);
    return Buffer.concat([len, t, data, crc]);
  };

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;

  const compressed = zlib.deflateSync(raw);
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', compressed),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// ───────── Carte « Ranker » (fenêtre de statut) ─────────
const RANKER_TIERS = [
  { name: 'Rang S', letter: 'S', color: '#fb7185' },
  { name: 'Rang A', letter: 'A', color: '#c084fc' },
  { name: 'Rang B', letter: 'B', color: '#38bdf8' },
  { name: 'Rang C', letter: 'C', color: '#fbbf24' },
  { name: 'Rang D', letter: 'D', color: '#cbd5e1' },
  { name: 'Rang E', letter: 'E', color: '#94a3b8' }
];

function cardSafeText(value, fallback = 'Joueur', max = 18) {
  const cleaned = String(value || '')
    .normalize('NFKC')
    .replace(/[^\u0020-\u007E\u00A0-\u00FF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .trim();
  return cleaned || fallback;
}

function pangoEscape(text) {
  return String(text).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}


// Indicatif téléphonique -> pays. Les indicatifs partagés ou ambigus (+1, +7)
// ne sont volontairement pas devinés.
const COUNTRY_DIAL_CODES = [
  ['229','BJ','Bénin',['#008751','#FCD116','#E8112D'],'benin'],
  ['237','CM','Cameroun',['#007A5E','#CE1126','#FCD116'],'cameroon'],
  ['235','TD','Tchad',['#002664','#FECB00','#C60C30'],'vertical'],
  ['236','CF','République centrafricaine',['#003082','#FFFFFF','#289728'],'horizontal'],
  ['239','ST','Sao Tomé-et-Principe',['#12AD2B','#FFCE00','#D21034'],'horizontal'],
  ['240','GQ','Guinée équatoriale',['#3E9A00','#FFFFFF','#E32118'],'horizontal'],
  ['245','GW','Guinée-Bissau',['#CE1126','#FCD116','#009E49'],'vertical'],
  ['225','CI',"Côte d’Ivoire",['#F77F00','#FFFFFF','#009E60'],'vertical'],
  ['221','SN','Sénégal',['#00853F','#FDEF42','#E31B23'],'senegal'],
  ['234','NG','Nigeria',['#008751','#FFFFFF','#008751'],'vertical'],
  ['233','GH','Ghana',['#CE1126','#FCD116','#006B3F'],'ghana'],
  ['228','TG','Togo',['#006A4E','#FCD116','#D21034'],'togo'],
  ['226','BF','Burkina Faso',['#EF2B2D','#009E49','#FCD116'],'burkina'],
  ['223','ML','Mali',['#14B53A','#FCD116','#CE1126'],'vertical'],
  ['227','NE','Niger',['#E05206','#FFFFFF','#0DB02B'],'niger'],
  ['224','GN','Guinée',['#CE1126','#FCD116','#009460'],'vertical'],
  ['232','SL','Sierra Leone',['#1EB53A','#FFFFFF','#0072C6'],'horizontal'],
  ['231','LR','Libéria',['#BF0A30','#FFFFFF','#002868'],'liberia'],
  ['220','GM','Gambie',['#CE1126','#FFFFFF','#0C1C8C'],'gambia'],
  ['238','CV','Cap-Vert',['#003893','#FFFFFF','#CF2027'],'capeverde'],
  ['241','GA','Gabon',['#009E60','#FCD116','#3A75C4'],'horizontal'],
  ['242','CG','Congo',['#009543','#FBDE4A','#DC241F'],'congo'],
  ['243','CD','RD Congo',['#007FFF','#F7D618','#CE1021'],'drc'],
  ['244','AO','Angola',['#CC092F','#000000','#FFCB00'],'angola'],
  ['27','ZA','Afrique du Sud',['#007749','#FFB81C','#DE3831'],'southafrica'],
  ['211','SS','Soudan du Sud',['#078930','#FFFFFF','#0F47AF'],'horizontal'],
  ['249','SD','Soudan',['#D21034','#FFFFFF','#000000'],'horizontal'],
  ['252','SO','Somalie',['#4189DD','#FFFFFF','#4189DD'],'horizontal'],
  ['253','DJ','Djibouti',['#6AB2E7','#12AD2B','#D7141A'],'horizontal'],
  ['291','ER','Érythrée',['#12AD2B','#4189DD','#EA0437'],'eritrea'],
  ['20','EG','Égypte',['#CE1126','#FFFFFF','#000000'],'egypt'],
  ['212','MA','Maroc',['#C1272D','#006233','#FFFFFF'],'morocco'],
  ['213','DZ','Algérie',['#006233','#FFFFFF','#D21034'],'algeria'],
  ['216','TN','Tunisie',['#E70013','#FFFFFF','#E70013'],'tunisia'],
  ['251','ET','Éthiopie',['#078930','#FCDD09','#DA121A'],'horizontal'],
  ['254','KE','Kenya',['#000000','#BB0000','#006600'],'kenya'],
  ['256','UG','Ouganda',['#000000','#FCDC04','#D90000'],'uganda'],
  ['255','TZ','Tanzanie',['#1EB53A','#00A3DD','#FCD116'],'tanzania'],
  ['250','RW','Rwanda',['#00A1DE','#FAD201','#20603D'],'horizontal'],
  ['257','BI','Burundi',['#CE1126','#FFFFFF','#1EB53A'],'burundi'],
  ['260','ZM','Zambie',['#198A00','#EF7D00','#000000'],'zambia'],
  ['263','ZW','Zimbabwe',['#006400','#FFD200','#D40000'],'zimbabwe'],
  ['258','MZ','Mozambique',['#007168','#000000','#FCE100'],'mozambique'],
  ['261','MG','Madagascar',['#FFFFFF','#FC3D32','#007E3A'],'madagascar'],
  ['230','MU','Maurice',['#EA2839','#1A206D','#FFD500'],'horizontal'],
  ['248','SC','Seychelles',['#003D88','#FCD856','#D62828'],'seychelles'],
  ['269','KM','Comores',['#3A75C4','#FFFFFF','#CE1126'],'comoros'],
  ['264','NA','Namibie',['#003580','#D21034','#009543'],'namibia'],
  ['265','MW','Malawi',['#000000','#CE1126','#339E35'],'horizontal'],
  ['266','LS','Lesotho',['#FFFFFF','#00209F','#009543'],'horizontal'],
  ['267','BW','Botswana',['#75AADB','#FFFFFF','#000000'],'horizontal'],
  ['268','SZ','Eswatini',['#3E5EB9','#FFD900','#B10C0C'],'horizontal'],
  ['33','FR','France',['#0055A4','#FFFFFF','#EF4135'],'vertical'],
  ['32','BE','Belgique',['#000000','#FCD116','#EF3340'],'vertical'],
  ['41','CH','Suisse',['#D52B1E','#FFFFFF','#D52B1E'],'switzerland'],
  ['49','DE','Allemagne',['#000000','#DD0000','#FFCE00'],'horizontal'],
  ['44','GB','Royaume-Uni',['#012169','#FFFFFF','#C8102E'],'uk'],
  ['353','IE','Irlande',['#169B62','#FFFFFF','#FF883E'],'vertical'],
  ['34','ES','Espagne',['#AA151B','#F1BF00','#AA151B'],'spain'],
  ['351','PT','Portugal',['#006600','#FF0000','#FF0000'],'portugal'],
  ['39','IT','Italie',['#009246','#FFFFFF','#CE2B37'],'vertical'],
  ['31','NL','Pays-Bas',['#AE1C28','#FFFFFF','#21468B'],'horizontal'],
  ['46','SE','Suède',['#006AA7','#FECC00','#006AA7'],'sweden'],
  ['47','NO','Norvège',['#BA0C2F','#FFFFFF','#00205B'],'norway'],
  ['45','DK','Danemark',['#C60C30','#FFFFFF','#C60C30'],'denmark'],
  ['48','PL','Pologne',['#FFFFFF','#DC143C','#DC143C'],'horizontal'],
  ['30','GR','Grèce',['#0D5EAF','#FFFFFF','#0D5EAF'],'greece'],
  ['52','MX','Mexique',['#006847','#FFFFFF','#CE1126'],'mexico'],
  ['55','BR','Brésil',['#009739','#FFDF00','#002776'],'brazil'],
  ['54','AR','Argentine',['#74ACDF','#FFFFFF','#74ACDF'],'horizontal'],
  ['56','CL','Chili',['#D52B1E','#FFFFFF','#0039A6'],'chile'],
  ['57','CO','Colombie',['#FCD116','#003893','#CE1126'],'colombia'],
  ['81','JP','Japon',['#FFFFFF','#BC002D','#FFFFFF'],'japan'],
  ['86','CN','Chine',['#DE2910','#FFDE00','#DE2910'],'china'],
  ['91','IN','Inde',['#FF9933','#FFFFFF','#138808'],'india'],
  ['62','ID','Indonésie',['#FF0000','#FFFFFF','#FF0000'],'horizontal'],
  ['63','PH','Philippines',['#0038A8','#FFFFFF','#CE1126'],'philippines'],
  ['60','MY','Malaisie',['#010066','#CC0001','#FFFFFF'],'malaysia'],
  ['66','TH','Thaïlande',['#A51931','#FFFFFF','#2D2A4A'],'thailand'],
  ['82','KR','Corée du Sud',['#FFFFFF','#CD2E3A','#0047A0'],'korea'],
  ['84','VN','Viêt Nam',['#DA251D','#FFDE00','#DA251D'],'vietnam'],
  ['966','SA','Arabie saoudite',['#006C35','#FFFFFF','#006C35'],'saudi'],
  ['971','AE','Émirats arabes unis',['#00732F','#FFFFFF','#000000'],'uae'],
  ['90','TR','Turquie',['#E30A17','#FFFFFF','#E30A17'],'turkey'],
  ['98','IR','Iran',['#239F40','#FFFFFF','#DA0000'],'horizontal'],
  ['61','AU','Australie',['#00008B','#FFFFFF','#C8102E'],'australia'],
  ['64','NZ','Nouvelle-Zélande',['#00247D','#FFFFFF','#CC142B'],'australia']
].map(([dial, iso, name, colors, style]) => ({ dial, iso, name, colors, style }))
 .sort((a, b) => b.dial.length - a.dial.length);

function countryFromJid(jid = '') {
  // Les LID ne sont pas des numéros téléphoniques : ne jamais les interpréter comme indicatifs.
  const normalized = String(jid || '').trim();
  if (!/@(?:s\.whatsapp\.net|c\.us)$/i.test(normalized)) {
    return { dial: '', iso: 'UN', name: 'Pays inconnu' };
  }
  const number = getNumber(normalized);
  if (!number) return { dial: '', iso: 'UN', name: 'Pays inconnu' };
  const country = COUNTRY_DIAL_CODES.find(item => number.startsWith(item.dial));
  return country || { dial: '', iso: 'UN', name: 'Pays inconnu' };
}

function starPolygon(cx, cy, outer, inner, points = 5) {
  const coords = [];
  for (let i = 0; i < points * 2; i++) {
    const radius = i % 2 === 0 ? outer : inner;
    const angle = -Math.PI / 2 + i * Math.PI / points;
    coords.push(`${(cx + Math.cos(angle) * radius).toFixed(1)},${(cy + Math.sin(angle) * radius).toFixed(1)}`);
  }
  return coords.join(' ');
}

function countryFlagSvg(country) {
  const code = country?.iso || 'UN';
  const [a, b, c] = country?.colors || ['#334155', '#64748B', '#334155'];
  const rect = (x, y, w, h, color) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${color}"/>`;
  let body = '';
  switch (code) {
    case 'BJ': body = rect(0,0,60,96,a)+rect(60,0,100,48,b)+rect(60,48,100,48,c); break;
    case 'CM': body = rect(0,0,53.4,96,a)+rect(53.3,0,53.4,96,b)+rect(106.6,0,53.4,96,c)+`<polygon points="${starPolygon(80,48,15,6)}" fill="#FCD116"/>`; break;
    case 'CI': case 'NG': case 'FR': case 'IE': case 'IT': case 'BE': case 'ML': case 'GN': case 'DZ': case 'MX':
      body = rect(0,0,53.4,96,a)+rect(53.3,0,53.4,96,b)+rect(106.6,0,53.4,96,c); break;
    case 'SN': body = rect(0,0,53.4,96,a)+rect(53.3,0,53.4,96,b)+rect(106.6,0,53.4,96,c)+`<polygon points="${starPolygon(80,48,14,6)}" fill="#00853F"/>`; break;
    case 'GH': case 'BF': body = rect(0,0,160,32,a)+rect(0,32,160,32,b)+rect(0,64,160,32,c)+`<polygon points="${starPolygon(80,48,16,7)}" fill="#111111"/>`; break;
    case 'TG': body = rect(0,0,160,19.2,'#006A4E')+rect(0,19.2,160,19.2,'#FCD116')+rect(0,38.4,160,19.2,'#006A4E')+rect(0,57.6,160,19.2,'#FCD116')+rect(0,76.8,160,19.2,'#006A4E')+rect(0,0,62,58,'#D21034')+`<polygon points="${starPolygon(31,29,13,5)}" fill="#FFFFFF"/>`; break;
    case 'NE': body = rect(0,0,160,32,a)+rect(0,32,160,32,b)+rect(0,64,160,32,c)+`<circle cx="80" cy="48" r="14" fill="#E05206"/>`; break;
    case 'SL': case 'GA': case 'EG': case 'NL': case 'PL': case 'AR': case 'ID': case 'TH': case 'ET': case 'RW': case 'IR': case 'ES': case 'CO': case 'UA':
      body = rect(0,0,160,32,a)+rect(0,32,160,32,b)+rect(0,64,160,32,c); break;
    case 'GM': body = rect(0,0,160,28,a)+rect(0,28,160,8,'#FFFFFF')+rect(0,36,160,24,b)+rect(0,60,160,8,'#FFFFFF')+rect(0,68,160,28,c); break;
    case 'JP': body = rect(0,0,160,96,'#FFFFFF')+`<circle cx="80" cy="48" r="25" fill="#BC002D"/>`; break;
    case 'CN': body = rect(0,0,160,96,'#DE2910')+`<polygon points="${starPolygon(37,29,17,7)}" fill="#FFDE00"/>`; break;
    case 'IN': body = rect(0,0,160,32,'#FF9933')+rect(0,32,160,32,'#FFFFFF')+rect(0,64,160,32,'#138808')+`<circle cx="80" cy="48" r="12" fill="none" stroke="#000080" stroke-width="3"/>`; break;
    case 'BR': body = rect(0,0,160,96,'#009739')+`<polygon points="80,12 148,48 80,84 12,48" fill="#FFDF00"/><circle cx="80" cy="48" r="23" fill="#002776"/>`; break;
    case 'US': case 'LR': case 'MY': case 'PH': case 'AU': case 'NZ':
      body = Array.from({length: 7}, (_,i)=>rect(0,i*96/7,160,96/7,i%2===0?'#C8102E':'#FFFFFF')).join('')+rect(0,0,67,51,'#012169')+`<polygon points="${starPolygon(33,25,12,5, code==='US'?5:5)}" fill="#FFFFFF"/>`; break;
    case 'GB': body = rect(0,0,160,96,'#012169')+`<path d="M0 0L160 96M160 0L0 96" stroke="#FFFFFF" stroke-width="24"/><path d="M0 0L160 96M160 0L0 96" stroke="#C8102E" stroke-width="10"/><path d="M80 0V96M0 48H160" stroke="#FFFFFF" stroke-width="30"/><path d="M80 0V96M0 48H160" stroke="#C8102E" stroke-width="16"/>`; break;
    case 'CH': body = rect(0,0,160,96,'#D52B1E')+rect(66,20,28,56,'#FFFFFF')+rect(52,34,56,28,'#FFFFFF'); break;
    case 'DE': body = rect(0,0,160,32,'#000000')+rect(0,32,160,32,'#DD0000')+rect(0,64,160,32,'#FFCE00'); break;
    case 'ZA': body = rect(0,0,160,48,'#DE3831')+rect(0,48,160,48,'#002395')+`<path d="M0 0L78 48L0 96Z" fill="#FFFFFF"/><path d="M0 7L68 48L0 89Z" fill="#FFB81C"/><path d="M0 16L58 48L0 80Z" fill="#000000"/><path d="M0 0L93 48L0 96" fill="none" stroke="#007749" stroke-width="27"/>`; break;
    case 'UN': body = rect(0,0,160,96,'#263449')+`<text x="80" y="69" text-anchor="middle" font-size="60" font-family="sans-serif" font-weight="bold" fill="#FFFFFF">?</text>`; break;
    default: {
      const horizontal = country?.style === 'horizontal' || ['DE','NL','PL','ES','AR','ID','TH','ET','RW','IR','EG','CO','UA','GA','SL'].includes(code);
      body = horizontal
        ? rect(0,0,160,32,a)+rect(0,32,160,32,b)+rect(0,64,160,32,c)
        : rect(0,0,53.4,96,a)+rect(53.3,0,53.4,96,b)+rect(106.6,0,53.4,96,c);
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="96" viewBox="0 0 160 96"><defs><clipPath id="flagClip"><rect x="0" y="0" width="160" height="96" rx="9"/></clipPath></defs><g clip-path="url(#flagClip)">${body}</g><rect x="1.5" y="1.5" width="157" height="93" rx="8" fill="none" stroke="#FFFFFF" stroke-opacity=".7" stroke-width="3"/></svg>`;
}

let rankerFontPath = null;
function ensureRankerFont(fontB64) {
  if (rankerFontPath && fs.existsSync(rankerFontPath)) return rankerFontPath;
  const target = path.join(os.tmpdir(), 'sitri-nel-tektur-v1.ttf');
  if (!fs.existsSync(target)) fs.writeFileSync(target, Buffer.from(fontB64, 'base64'));
  rankerFontPath = target;
  return target;
}

// ---------------------------------------------------------------
// CARTE PROFIL / RANK : design « verre dépoli » + animations
// ---------------------------------------------------------------
function hexToRgb(hex) {
  const h = String(hex).replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const n = parseInt(full, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

function mixHex(hex, other, amount) {
  const a = hexToRgb(hex);
  const b = hexToRgb(other);
  const mix = (x, y) => Math.round(x + (y - x) * amount);
  return `#${[mix(a.r, b.r), mix(a.g, b.g), mix(a.b, b.b)].map(v => v.toString(16).padStart(2, '0')).join('')}`;
}

// Géométrie commune à la carte statique et à l'animation
const CARD_LAYOUT = {
  avatar: { cx: 253, cy: 255, r: 138 },
  badge: { cx: 253, cy: 440, w: 236, h: 58 },
  tileY: 316,
  tileH: 136,
  tileW: 206,
  tileXs: [526, 756, 986],
  bar: { x: 530, y: 520, w: 658, h: 18 },
  overlay: { x: 520, y: 360, w: 690, h: 300 }
};

function cardIcon(name, x, y, size, color) {
  const paths = {
    zap: '<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>',
    shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
    coin: '<circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/>',
    star: '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/>'
  };
  return `<g transform="translate(${x} ${y}) scale(${(size / 24).toFixed(3)})" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${paths[name]}</g>`;
}

function makeCardText(sharpFn, fontfile) {
  return async (markup, { size = 24, color = '#FFFFFF', left = 0, top = 0, centerX, centerY, rightX, width, spacing = 0, alpha } = {}) => {
    const attrs = [`foreground="${color}"`];
    if (spacing) attrs.push(`letter_spacing="${Math.round(spacing * 1024)}"`);
    if (alpha) attrs.push(`alpha="${alpha}"`);
    const { data: buf, info } = await sharpFn({
      text: { text: `<span ${attrs.join(' ')}>${markup}</span>`, font: `SitriTektur ${size}`, fontfile, rgba: true, dpi: 72, ...(width ? { width } : {}) }
    }).png().toBuffer({ resolveWithObject: true });
    let x = left;
    let y = top;
    if (centerX !== undefined) x = Math.round(centerX - info.width / 2);
    if (centerY !== undefined) y = Math.round(centerY - info.height / 2);
    if (rightX !== undefined) x = Math.round(rightX - info.width);
    return { input: buf, left: Math.max(0, x), top: Math.max(0, y), info };
  };
}

async function renderRankerCard(data, sharpFn, fontB64) {
  const W = 1280;
  const H = 720;
  const L = CARD_LAYOUT;
  const fontfile = ensureRankerFont(fontB64);
  const rankClean = String(data.rankLabel || 'Rang E').replace(/[^A-Za-z0-9 ]/g, '').trim();
  const tier = RANKER_TIERS.find(t => t.name.toLowerCase() === rankClean.toLowerCase() || t.letter.toLowerCase() === rankClean.toLowerCase()) || RANKER_TIERS[RANKER_TIERS.length - 1];
  const accent = tier.color;
  const accentSoft = mixHex(accent, '#FFFFFF', 0.45);
  const accentDeep = mixHex(accent, '#000000', 0.55);
  const username = cardSafeText(data.username, 'Joueur', 26).toUpperCase();
  const country = data.country || { iso: 'UN', name: 'Pays inconnu' };
  const modeLabel = data.mode === 'rank' ? 'XRANK' : data.mode === 'xp' ? 'XP PROFILE' : 'XPROFIL';
  const tileColors = [accentSoft, '#38BDF8', '#FBBF24'];
  const tileIcons = ['shield', 'zap', 'coin'];

  const tiles = L.tileXs.map((x, i) => `
    <rect x="${x}" y="${L.tileY}" width="${L.tileW}" height="${L.tileH}" rx="22" fill="url(#glass)" stroke="#FFFFFF" stroke-opacity=".10"/>
    <rect x="${x}" y="${L.tileY}" width="${L.tileW}" height="${L.tileH}" rx="22" fill="none" stroke="${tileColors[i]}" stroke-opacity=".38" stroke-width="1.4"/>
    <path d="M${x + 24} ${L.tileY + 1}H${x + L.tileW - 24}" stroke="${tileColors[i]}" stroke-opacity=".9" stroke-width="2" stroke-linecap="round"/>
    <circle cx="${x + L.tileW - 30}" cy="${L.tileY + L.tileH - 26}" r="46" fill="url(#tileGlow${i})"/>
    ${cardIcon(tileIcons[i], x + 20, L.tileY + 16, 22, tileColors[i])}`).join('');

  const tileGradients = tileColors.map((c, i) =>
    `<radialGradient id="tileGlow${i}"><stop offset="0" stop-color="${c}" stop-opacity=".11"/><stop offset="1" stop-color="${c}" stop-opacity="0"/></radialGradient>`).join('');

  const a = L.avatar;
  const b = L.badge;
  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#04060E"/><stop offset=".55" stop-color="#0B1124"/><stop offset="1" stop-color="#060814"/></linearGradient>
    <radialGradient id="auroraA"><stop offset="0" stop-color="${accent}" stop-opacity=".34"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
    <radialGradient id="auroraB"><stop offset="0" stop-color="#7C3AED" stop-opacity=".30"/><stop offset="1" stop-color="#7C3AED" stop-opacity="0"/></radialGradient>
    <radialGradient id="auroraC"><stop offset="0" stop-color="#0EA5E9" stop-opacity=".20"/><stop offset="1" stop-color="#0EA5E9" stop-opacity="0"/></radialGradient>
    <linearGradient id="edge" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${accentSoft}" stop-opacity=".95"/><stop offset=".5" stop-color="#FFFFFF" stop-opacity=".10"/><stop offset="1" stop-color="${accent}" stop-opacity=".6"/></linearGradient>
    <linearGradient id="glass" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".09"/><stop offset="1" stop-color="#FFFFFF" stop-opacity=".02"/></linearGradient>
    <linearGradient id="ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${accentSoft}"/><stop offset=".5" stop-color="${accent}"/><stop offset="1" stop-color="${accentDeep}"/></linearGradient>
    <linearGradient id="badgeFill" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${accentDeep}" stop-opacity=".95"/><stop offset="1" stop-color="#0B1226" stop-opacity=".95"/></linearGradient>
    <linearGradient id="underline" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${accentSoft}"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></linearGradient>
    <linearGradient id="track" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0B1226"/><stop offset="1" stop-color="#131C36"/></linearGradient>
    <radialGradient id="vig" cx=".5" cy=".5" r=".78"><stop offset=".62" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".6"/></radialGradient>
    <pattern id="dots" width="26" height="26" patternUnits="userSpaceOnUse"><circle cx="2" cy="2" r="1" fill="#FFFFFF" fill-opacity=".055"/></pattern>
    <filter id="blur18" x="-50%" y="-50%" width="200%" height="200%"><feGaussianBlur stdDeviation="18"/></filter>
    ${tileGradients}
  </defs>
  <rect width="${W}" height="${H}" fill="url(#bg)"/>
  <ellipse cx="250" cy="250" rx="400" ry="330" fill="url(#auroraA)"/>
  <ellipse cx="1080" cy="90" rx="440" ry="250" fill="url(#auroraB)"/>
  <ellipse cx="900" cy="720" rx="480" ry="230" fill="url(#auroraC)"/>
  <rect width="${W}" height="${H}" fill="url(#dots)"/>
  <rect width="${W}" height="${H}" fill="url(#vig)"/>
  <rect x="14" y="14" width="1252" height="692" rx="32" fill="none" stroke="url(#edge)" stroke-width="1.6"/>

  <rect x="48" y="48" width="410" height="624" rx="30" fill="url(#glass)" stroke="#FFFFFF" stroke-opacity=".10"/>
  <rect x="48" y="48" width="410" height="624" rx="30" fill="none" stroke="url(#edge)" stroke-opacity=".55" stroke-width="1.4"/>
  <rect x="486" y="48" width="746" height="624" rx="30" fill="url(#glass)" stroke="#FFFFFF" stroke-opacity=".10"/>
  <rect x="486" y="48" width="746" height="624" rx="30" fill="none" stroke="url(#edge)" stroke-opacity=".38" stroke-width="1.4"/>

  <circle cx="${a.cx}" cy="${a.cy}" r="${a.r + 20}" fill="${accent}" fill-opacity=".30" filter="url(#blur18)"/>
  <circle cx="${a.cx}" cy="${a.cy}" r="${a.r + 12}" fill="none" stroke="url(#ring)" stroke-width="5"/>
  <circle cx="${a.cx}" cy="${a.cy}" r="${a.r + 3}" fill="#0B1226"/>

  <rect x="${b.cx - b.w / 2}" y="${b.cy - b.h / 2}" width="${b.w}" height="${b.h}" rx="${b.h / 2}" fill="url(#badgeFill)" stroke="${accent}" stroke-width="2"/>
  ${cardIcon('star', b.cx - b.w / 2 + 22, b.cy - 13, 26, accentSoft)}

  <path d="M526 106H1192" stroke="url(#underline)" stroke-opacity=".7" stroke-width="1.5"/>
  <rect x="526" y="198" width="96" height="4" rx="2" fill="url(#underline)"/>
  ${tiles}
  <rect x="526" y="${L.bar.y - 4}" width="666" height="${L.bar.h + 8}" rx="13" fill="url(#track)" stroke="#FFFFFF" stroke-opacity=".12"/>
  <path d="M526 568H1192" stroke="#FFFFFF" stroke-opacity=".10" stroke-width="1.2"/>
</svg>`;

  const layers = [];
  const text = makeCardText(sharpFn, fontfile);
  const add = async (markup, opts) => {
    const item = await text(markup, opts);
    layers.push({ input: item.input, left: item.left, top: item.top });
  };

  // Photo de profil ronde
  const d = a.r * 2;
  let avatarPng = null;
  if (data.avatarBuffer) {
    try {
      const mask = Buffer.from(`<svg width="${d}" height="${d}"><circle cx="${a.r}" cy="${a.r}" r="${a.r}" fill="#fff"/></svg>`);
      avatarPng = await sharpFn(data.avatarBuffer)
        .rotate()
        .resize(d, d, { fit: 'cover', position: 'attention' })
        .ensureAlpha()
        .composite([{ input: mask, blend: 'dest-in' }])
        .png()
        .toBuffer();
    } catch (error) {
      logger.debug({ error: error?.message }, 'Photo de profil non exploitable pour la carte.');
    }
  }
  if (!avatarPng) {
    const placeholder = `<svg xmlns="http://www.w3.org/2000/svg" width="${d}" height="${d}"><defs><linearGradient id="p" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${accentDeep}"/><stop offset="1" stop-color="#1E1B4B"/></linearGradient><clipPath id="c"><circle cx="${a.r}" cy="${a.r}" r="${a.r}"/></clipPath></defs><g clip-path="url(#c)"><rect width="${d}" height="${d}" fill="url(#p)"/><circle cx="${a.r}" cy="${a.r - 28}" r="52" fill="#FFFFFF" fill-opacity=".85"/><path d="M${a.r - 100} ${d}C${a.r - 100} ${a.r + 70} ${a.r - 55} ${a.r + 40} ${a.r} ${a.r + 40}S${a.r + 100} ${a.r + 70} ${a.r + 100} ${d}Z" fill="#FFFFFF" fill-opacity=".85"/></g></svg>`;
    avatarPng = await sharpFn(Buffer.from(placeholder)).png().toBuffer();
  }
  layers.push({ input: avatarPng, left: a.cx - a.r, top: a.cy - a.r });

  const flagPng = await sharpFn(Buffer.from(countryFlagSvg(country))).resize(124, 74).png().toBuffer();
  layers.push({ input: flagPng, left: 526, top: 218 });

  // Grande lettre de rang en filigrane
  await add(tier.letter, { size: 230, color: accent, alpha: '11%', centerX: a.cx, top: 478 });

  await add('SITRI-NEL', { size: 22, color: accentSoft, left: 86, top: 70, spacing: 5 });
  await add('MEMBER CARD', { size: 15, color: '#94A3B8', centerX: a.cx, top: 504, spacing: 5 });
  await add(`RANG ${tier.letter}`, { size: 27, color: '#F8FAFC', centerX: b.cx + 16, centerY: b.cy, spacing: 3 });

  await add('PLAYER STATISTICS', { size: 18, color: '#94A3B8', left: 526, top: 70, spacing: 4 });
  await add(modeLabel, { size: 18, color: accentSoft, rightX: 1192, top: 70, spacing: 4 });
  await add(pangoEscape(username), { size: username.length > 21 ? 40 : username.length > 15 ? 48 : 58, color: '#F8FAFC', left: 526, top: 120, width: 666 });

  const countryName = String(country.name || 'Pays inconnu').toUpperCase();
  await add('COUNTRY', { size: 14, color: '#94A3B8', left: 668, top: 218, spacing: 4 });
  await add(pangoEscape(countryName), { size: countryName.length > 18 ? 24 : 30, color: '#F8FAFC', left: 668, top: 238, width: 520 });
  await add(country.dial ? `+${country.dial}` : 'INDICATIF NON DISPONIBLE', { size: 16, color: '#94A3B8', left: 668, top: 275, spacing: 2 });

  const labels = ['LEVEL', 'XP TOTAL', 'XCOINS'];
  for (let i = 0; i < 3; i++) {
    await add(labels[i], { size: 15, color: tileColors[i], left: L.tileXs[i] + 52, top: L.tileY + 17, spacing: 3 });
  }

  await add('LEVEL PROGRESS', { size: 16, color: '#94A3B8', left: 526, top: 482, spacing: 4 });
  await add('RANK POSITION', { size: 15, color: '#94A3B8', left: 526, top: 578, spacing: 4 });
  await add('KAY≈DEN  •  SITRI-NEL', { size: 16, color: '#64748B', rightX: 1192, top: 626, spacing: 1 });

  return sharpFn(Buffer.from(svg)).composite(layers).png().toBuffer();
}

// Police Tektur (SIL OFL 1.1), réduite aux caractères latins et renommée pour un rendu identique partout
const RANKER_FONT_B64 = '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REZMVAAaY3lybAAaZ3JlawAabGF0bgAeABQAAAAQAAJDQVQgACpOTEQgAEYAAP//AAoAAwAEAAUABgAHAAgACQAKAAsADAAA//8ACwABAAMABAAFAAYABwAIAAkACgALAAwAAP//AAwAAAACAAMABAAFAAYABwAIAAkACgALAAwADWxpZ2EAUGxvY2wAVmxvY2wAXHBudW0AYnNzMDEAaHNzMDIAcnNzMDMAfHNzMDQAhnNzMDUAkHN1YnMAmnN1cHMAoHRudW0Apnplcm8ArAAAAAEABQAAAAEAAAAAAAEAAwAAAAEACQAGAAEACwAAAQAABgABAAwAAAEBAAYAAQANAAABAgAGAAEADgAAAQMABgABAA8AAAEEAAAAAQAHAAAAAQAGAAAAAQAIAAAAAQAKABAAIgBYAGYAegCwAMoBAAEOARwBNAFmAYgBugHQAfICBgAGAAAAAQAIAAEASgABAAgAAgAGABYAAQASAAEAAQASAAEAAAABAAEAMAABAAEAMAABAAAAAgABAAAAAQAIAAEAFABeAAEAAAABAAgAAQAGAF0AAQABAKMABgAAAAEACAABAEAAAgAKABwAAQAEAAEAWQABAAAAAQAAAAQAAQAEAAEAWgABAAAAAQAAAAQAAQAAAAEACAACAAoAAgBkAGUAAQACABAALgAEAAAAAQAIAAEAJgACAAoAFAABAAQAYgACABAAAgAGAAwAYwACABAAYwACAGQAAQACAA8AWQABAAAAAQAIAAEAIgAUAAEAAAABAAgAAQAUAB4AAQAAAAEACAABAAYACgACAAEAswC8AAAAAQAAAAEACAACABoACgC0ALUAtgC3ALgAuQC6ALsAvACzAAIAAgC+AMYAAADcANwACQABAAAAAQAIAAIADgAEANsA3ADdAN4AAQAEALMAvQDHANEAAQAAAAEACAACABYACAADAQIBAwEEAQUBBgEHAQgAAQAIAAIAPwBBAEMARQBHAEkASwABAAAAAQAIAAIAJAAEAAYADAAcAQkAAQAAAAEACAACAA4ABAAHAA0AHQEKAAEABAAFAAsAGwBNAAEAAAABAAgAAQAGAAEAAQABABQAAQAAAAEACAABAAYAAQABAAEAEgABAAEACAACAAAAFAACAAAAJAACd2R0aAEGAAB3Z2h0AQcAAQAEABAAAQAAAAIBEABkAAAAAQABAAABCQH0AAA=';

async function generateProfileVisualCard(data) {
  const sharpMod = await import('sharp');
  const sharpFn = sharpMod.default || sharpMod;
  return renderRankerCard(data, sharpFn, RANKER_FONT_B64);
}

async function resolveProfileTarget(message, sender) {
  const ctx = getContextInfo(message);
  const mentioned = ctx?.mentionedJid?.[0];
  const quotedSender = ctx?.stanzaId && ctx?.participant ? ctx.participant : '';
  const rawTarget = mentioned || quotedSender || sender;
  const targetJid = (await resolvePhoneJid(rawTarget, message?.key?.remoteJid)) || sender;

  let avatarBuffer = null;
  try {
    const picUrl = await sock?.profilePictureUrl(targetJid, 'image');
    if (picUrl) {
      const dl = await downloadImageBuffer(picUrl);
      avatarBuffer = dl?.buffer || null;
    }
  } catch {
    avatarBuffer = null;
  }

  const mem = await getUserMemory(targetJid);
  const livePush = targetJid === sender ? String(message?.pushName || '').trim() : '';
  if (livePush) rememberWaName(targetJid, livePush).catch(() => {});

  // Priorité au pseudo WhatsApp actuel (jamais l'ancien nom figé dans la mémoire)
  const waName =
    livePush ||
    (await getWaName(targetJid)) ||
    (normalizeJid(rawTarget) !== targetJid ? await getWaName(rawTarget) : '');
  const displayName = waName || mem.name || getNumber(targetJid) || 'Ranker';

  return { targetJid, displayName, avatarBuffer };
}

// Transforme la carte PNG en animation MP4 très fluide, sans audio ni texte externe.
// WhatsApp ne prend pas en charge les calques animés dans une photo statique : MP4 est le format fiable.
// Transforme la carte PNG en MP4 animé (sans son, sans texte ajouté par WhatsApp)
async function animateProfileCardPng(pngBuffer, data) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sitri-ranker-'));
  const input = path.join(dir, 'card.png');
  const output = path.join(dir, 'card.mp4');
  fs.writeFileSync(input, pngBuffer);
  let ffmpegBin = 'ffmpeg';

  try {
    const ffmpegModule = await import('ffmpeg-static').catch(() => null);
    if (ffmpegModule?.default) ffmpegBin = ffmpegModule.default;

    const sharpModule = await import('sharp');
    const sharpFn = sharpModule.default || sharpModule;
    const fontfile = ensureRankerFont(RANKER_FONT_B64);
    const L = CARD_LAYOUT;
    const text = makeCardText(sharpFn, fontfile);

    const rankClean = String(data.rankLabel || 'Rang E').replace(/[^A-Za-z0-9 ]/g, '').trim();
    const tier = RANKER_TIERS.find(t => t.name.toLowerCase() === rankClean.toLowerCase() || t.letter.toLowerCase() === rankClean.toLowerCase()) || RANKER_TIERS[RANKER_TIERS.length - 1];
    const accent = tier.color;
    const accentSoft = mixHex(accent, '#FFFFFF', 0.45);

    const xp = Math.max(0, Math.floor(Number(data.xp) || 0));
    const coins = Math.max(0, Math.floor(Number(data.coins) || 0));
    const level = Math.max(1, Math.floor(Number(data.level) || 1));
    const position = Math.max(1, Math.floor(Number(data.position) || 1));
    const totalUsers = Math.max(position, Math.floor(Number(data.totalUsers) || 1));
    const currentLevelXp = Math.max(0, Number(data.currentLevelXp) || 0);
    const nextLevelXp = Math.max(currentLevelXp + 1, Number(data.nextLevelXp) || 100);
    const levelXp = Math.max(1, nextLevelXp - currentLevelXp);
    const progressXp = Math.min(levelXp, Math.max(0, xp - currentLevelXp));
    const ratio = Math.min(1, Math.max(0, progressXp / levelXp));

    // --- Petits éléments lumineux, créés une seule fois ---
    const sprite = async (name, svg) => {
      const file = path.join(dir, name);
      await sharpFn(Buffer.from(svg)).png().toFile(file);
      return file;
    };
    const a = L.avatar;
    const b = L.badge;
    const sparkleFile = await sprite('sparkle.png', `<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44"><defs><radialGradient id="g"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".95"/><stop offset=".35" stop-color="${accentSoft}" stop-opacity=".45"/><stop offset="1" stop-color="${accentSoft}" stop-opacity="0"/></radialGradient></defs><circle cx="22" cy="22" r="22" fill="url(#g)"/><path d="M22 3L25 19L41 22L25 25L22 41L19 25L3 22L19 19Z" fill="#FFFFFF" fill-opacity=".95"/></svg>`);
    const shineFile = await sprite('shine.png', `<svg xmlns="http://www.w3.org/2000/svg" width="760" height="720"><defs><linearGradient id="s" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/><stop offset=".5" stop-color="#FFFFFF" stop-opacity=".10"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient></defs><g transform="skewX(-20)"><rect x="330" y="0" width="230" height="720" fill="url(#s)"/></g></svg>`);
    // Lueurs pulsées : image en niveaux de gris (la luminosité devient la transparence), moitié de la taille puis agrandie
    const grayGlow = async (name, w, h, inner) => {
      const file = path.join(dir, name);
      await sharpFn(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><defs><filter id="b" x="-40%" y="-40%" width="180%" height="180%"><feGaussianBlur stdDeviation="6.5"/></filter></defs><rect width="${w}" height="${h}" fill="#000"/>${inner}</svg>`)).greyscale().png().toFile(file);
      return file;
    };
    const ringGlowFile = await grayGlow('ringglow.png', 230, 230, `<circle cx="115" cy="115" r="${(a.r + 12) / 2}" fill="none" stroke="#FFF" stroke-width="8" filter="url(#b)"/>`);
    const badgeGlowFile = await grayGlow('badgeglow.png', 165, 65, `<rect x="23" y="18" width="${b.w / 2}" height="${b.h / 2}" rx="${b.h / 4}" fill="none" stroke="#FFF" stroke-width="5" filter="url(#b)"/>`);
    const tipFile = await sprite('tip.png', `<svg xmlns="http://www.w3.org/2000/svg" width="56" height="56"><defs><radialGradient id="g"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".95"/><stop offset=".3" stop-color="${accentSoft}" stop-opacity=".6"/><stop offset="1" stop-color="${accentSoft}" stop-opacity="0"/></radialGradient></defs><circle cx="28" cy="28" r="28" fill="url(#g)"/></svg>`);
    const barFile = await sprite('barfill.png', `<svg xmlns="http://www.w3.org/2000/svg" width="${L.bar.w}" height="${L.bar.h}"><defs><linearGradient id="f" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="${mixHex(accent, '#000000', 0.15)}"/><stop offset="1" stop-color="${accentSoft}"/></linearGradient><linearGradient id="gl" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FFFFFF" stop-opacity=".45"/><stop offset=".5" stop-color="#FFFFFF" stop-opacity=".05"/><stop offset="1" stop-color="#000000" stop-opacity=".12"/></linearGradient></defs><rect width="${L.bar.w}" height="${L.bar.h}" rx="9" fill="url(#f)"/><rect width="${L.bar.w}" height="${L.bar.h}" rx="9" fill="url(#gl)"/></svg>`);

    // --- Chiffres animés : 85 images, mouvement décéléré ---
    const frameCount = 85;
    const ease = t => 1 - Math.pow(1 - t, 3);
    const O = L.overlay;
    const valueSize = (value, base) => (String(value).length > 7 ? base - 19 : String(value).length > 5 ? base - 10 : base);

    const suffix = await text(`/ ${totalUsers} JOUEUR${totalUsers > 1 ? 'S' : ''}`, { size: 18, color: '#64748B', left: 0, top: 0, spacing: 2 });

    for (let frame = 0; frame < frameCount; frame++) {
      const amount = ease(Math.min(1, frame / (frameCount - 1)));
      const animatedXp = Math.round(xp * amount);
      const animatedCoins = Math.round(coins * amount);
      const animatedLevel = Math.max(1, Math.round(level * amount));
      const animatedLevelXp = Math.round(progressXp * amount);
      const animatedPosition = Math.max(position, Math.round(totalUsers - (totalUsers - position) * amount));

      const items = await Promise.all([
        text(String(animatedLevel), { size: valueSize(animatedLevel, 58), color: '#F8FAFC', centerX: L.tileXs[0] + L.tileW / 2, centerY: L.tileY + 84 }),
        text(String(animatedXp), { size: valueSize(xp, 54), color: '#7DD3FC', centerX: L.tileXs[1] + L.tileW / 2, centerY: L.tileY + 84 }),
        text(String(animatedCoins), { size: valueSize(coins, 54), color: '#FCD34D', centerX: L.tileXs[2] + L.tileW / 2, centerY: L.tileY + 84 }),
        text(`${animatedLevelXp} / ${levelXp} XP`, { size: 18, color: '#E2E8F0', rightX: 1192, top: 478, spacing: 1 }),
        text(`#${animatedPosition}`, { size: 44, color: accentSoft, left: 526, top: 600 })
      ]);

      const positionItem = items[4];
      const suffixLeft = positionItem.left + positionItem.info.width + 16;
      const suffixTop = positionItem.top + Math.round((positionItem.info.height - suffix.info.height) / 2) + 6;
      const layers = [
        ...items.map(item => ({ input: item.input, left: Math.max(0, item.left - O.x), top: Math.max(0, item.top - O.y) })),
        { input: suffix.input, left: Math.max(0, suffixLeft - O.x), top: Math.max(0, suffixTop - O.y) }
      ];
      const framePath = path.join(dir, `stats_${String(frame).padStart(3, '0')}.png`);
      await sharpFn({ create: { width: O.w, height: O.h, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite(layers).png().toFile(framePath);
    }

    // --- Montage : barre qui se remplit, lueurs qui pulsent, reflet qui traverse, étincelles ---
    const bar = L.bar;
    const reveal = `(1-pow(1-min(t/2.8,1),3))`;
    const revealG = `(1-pow(1-min(T/2.8,1),3))`;
    const sparkles = [[60, 190, 0.0], [425, 160, 0.9], [472, 330, 1.8], [1215, 108, 2.7], [1150, 236, 3.6], [1112, 308, 4.5], [472, 540, 5.2], [1250, 430, 0.4]];
    const sparkleSplit = sparkles.map((_, i) => `[sp${i}]`).join('');
    const sparkleBranches = sparkles.map(([, , phase], i) =>
      `[sp${i}]geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*max(0,sin(2*PI*(T/3+${(phase / 6).toFixed(3)})))'[tw${i}]`);

    const accentHex = `0x${accent.replace('#', '')}`;
    const loopIn = n => `[${n}:v]loop=loop=-1:size=1`;
    const pulse = period => `(0.30+0.70*(0.5+0.5*sin(2*PI*T/${period})))`;

    const chain = [];
    chain.push(`${loopIn(0)},format=rgba[base]`);
    chain.push(`[1:v]format=rgba[cnt]`);
    chain.push(`${loopIn(2)},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='if(lt(X,${bar.w}*${ratio.toFixed(6)}*${revealG}),alpha(X,Y),0)'[bar]`);
    // Lueurs de l'anneau et du badge : transparence pulsée sur une image en gris, puis couleur ajoutée
    chain.push(`${loopIn(3)},format=gray,geq=lum='lum(X,Y)*${pulse(2)}',scale=460:460:flags=bilinear[rga]`);
    chain.push(`color=c=${accentHex}:s=460x460:r=30[rgc]`);
    chain.push(`[rgc][rga]alphamerge[rg]`);
    chain.push(`${loopIn(4)},format=gray,geq=lum='lum(X,Y)*${pulse(1.5)}',scale=330:130:flags=bilinear[bga]`);
    chain.push(`color=c=${accentHex}:s=330x130:r=30[bgc]`);
    chain.push(`[bgc][bga]alphamerge[bg]`);
    chain.push(`${loopIn(5)},format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(0.55+0.45*sin(2*PI*T/1))'[tip]`);
    chain.push(`${loopIn(6)},format=rgba[shine]`);
    chain.push(`${loopIn(7)},format=rgba,split=${sparkles.length}${sparkleSplit}`);
    chain.push(...sparkleBranches);
    chain.push(`[base][rg]overlay=x=${a.cx - 230}:y=${a.cy - 230}[v1]`);
    chain.push(`[v1][bg]overlay=x=${b.cx - 165}:y=${b.cy - 65}[v2]`);
    chain.push(`[v2][bar]overlay=x=${bar.x}:y=${bar.y}[v3]`);
    chain.push(`[v3][cnt]overlay=x=${L.overlay.x}:y=${L.overlay.y}:eof_action=repeat[v4]`);
    chain.push(`[v4][tip]overlay=x='${bar.x}+${bar.w}*${ratio.toFixed(6)}*${reveal}-28':y=${bar.y + bar.h / 2 - 28}[v5]`);
    let last = 'v5';
    sparkles.forEach(([x, y, phase], i) => {
      chain.push(`[${last}][tw${i}]overlay=x=${x - 22}:y='${y - 22}-22*mod(t+${phase.toFixed(2)},6)/6'[s${i}]`);
      last = `s${i}`;
    });
    chain.push(`[${last}][shine]overlay=x='-760+mod(t*340,2040)':y=0[v6]`);
    chain.push(`[v6]fade=t=in:st=0:d=0.4,format=yuv420p[out]`);

    await runBinary(ffmpegBin, [
      '-y',
      '-framerate', '30', '-i', input,
      '-framerate', '30', '-start_number', '0', '-i', path.join(dir, 'stats_%03d.png'),
      '-framerate', '30', '-i', barFile,
      '-framerate', '30', '-i', ringGlowFile,
      '-framerate', '30', '-i', badgeGlowFile,
      '-framerate', '30', '-i', tipFile,
      '-framerate', '30', '-i', shineFile,
      '-framerate', '30', '-i', sparkleFile,
      '-filter_complex', chain.join(';'), '-map', '[out]', '-t', '6', '-r', '30', '-an',
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
      '-pix_fmt', 'yuv420p', '-movflags', '+faststart', output
    ], { timeout: 120000, maxBuffer: 16 * 1024 * 1024 });

    const result = await fs.promises.readFile(output);
    if (!result.length) throw new Error('Le fichier MP4 généré est vide.');
    return result;
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
  }
}

async function getGlobalRankPosition(jid, xp, coins) {
  const result = await db.execute({
    sql: `SELECT
            (SELECT COUNT(*) FROM users
              WHERE xp > ?
                 OR (xp = ? AND coins > ?)
                 OR (xp = ? AND coins = ? AND jid < ?)) + 1 AS position,
            (SELECT COUNT(*) FROM users) AS totalUsers`,
    args: [xp, xp, coins, xp, coins, jid]
  });
  const row = result.rows?.[0] || {};
  return {
    position: Math.max(1, Number(row.position) || 1),
    totalUsers: Math.max(1, Number(row.totalUsers) || 1)
  };
}

async function sendVisualStatCard(jid, message, sender, command) {
  try {
    const { targetJid, displayName, avatarBuffer } = await resolveProfileTarget(message, sender);
    const user = await getUser(targetJid);
    const xp = Number(user?.xp || 0);
    const coins = Number(user?.coins || 0);
    const level = getLevelFromXp(xp);
    const { currentLevelXp, nextLevelXp } = getXpBoundsForLevel(level);
    const rankLabel = getRank(xp);
    const { position, totalUsers } = await getGlobalRankPosition(targetJid, xp, coins);
    const country = countryFromJid(targetJid);

    const cardData = {
      username: displayName,
      avatarBuffer,
      level,
      xp,
      currentLevelXp,
      nextLevelXp,
      coins,
      rankLabel,
      position,
      totalUsers,
      country,
      mode: command === 'rank' ? 'rank' : command === 'xp' ? 'xp' : 'profil'
    };

    const cardBuffer = await generateProfileVisualCard(cardData);
    const animatedBuffer = await animateProfileCardPng(cardBuffer, cardData);
    await sock.sendMessage(
      jid,
      {
        video: animatedBuffer,
        mimetype: 'video/mp4',
        fileName: 'Sitri-Nel-Card.mp4',
        gifPlayback: true
      },
      { quoted: message }
    );
  } catch (error) {
    logger.error({ error: error?.message, stack: error?.stack }, 'Génération/envoi de la carte animée impossible.');
    try {
      await sendReply(jid, '⚠️ Je n’ai pas réussi à générer la carte pour le moment. Réessaie dans un instant.', message);
    } catch {}
  }
}

// ------------------------------------------------------------
// 22. QUIZ INTELLIGENT (GÉNÉRATION IA + SECOURS)
// ------------------------------------------------------------

const fallbackQuizQuestions = [
  { question: 'Dans Naruto, quel est le nom véritable de l’ermite des crapauds qui a entraîné Minato et Naruto ?', answer: 'jiraiya' },
  { question: 'Dans Dragon Ball Z, quelle est l’attaque signature perforante inventée par Piccolo pour vaincre Raditz ?', answer: 'makankosappo' },
  { question: 'Dans Jujutsu Kaisen, quelle est l’extension du territoire de Satoru Gojo ?', answer: 'sphere de l espace infini' },
  { question: 'Dans Hunter x Hunter, quel type de Nen possède Gon Freecss ?', answer: 'renforcement' },
  { question: 'Dans Demon Slayer, quel souffle utilise Zenitsu Agatsuma ?', answer: 'souffle de la foudre' },
  { question: 'Dans One Piece, quel est le nom du sabre noir légendaire manié par Dracule Mihawk ?', answer: 'yoru' },
  { question: 'Quelle planète du système solaire possède la plus grande lune, Ganymède ?', answer: 'jupiter' },
  { question: 'Quel élément chimique a pour symbole Au ?', answer: 'or' }
];

function normalizeAnswer(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim()
    .replace(/^(le|la|les|l'|un|une|des|du|de la|the|a|an)\s+/i, '')
    .replace(/[.!?,;:'"()\[\]]/g, '')
    .replace(/\s+/g, ' ');
}

function isAnswerCloseEnough(submitted, expected) {
  const sub = normalizeAnswer(submitted);
  const exp = normalizeAnswer(expected);

  if (!sub || !exp) return false;
  if (sub === exp) return true;
  if (exp.length >= 4 && (sub.includes(exp) || exp.includes(sub))) return true;

  return false;
}

async function generateDynamicQuizQuestion(theme = '', chatJid = '') {
  if (!CONFIG.groqKey) return null;

  const topicHint = theme
    ? `sur le thème précis : "${theme}"`
    : 'sur les animés/mangas célèbres, la culture générale, la science ou l’histoire (pose une question vérifiable et précise)';

  const prompt = `Génère UNE question de quiz 100% véridique et précise ${topicHint}.
Réponds UNIQUEMENT au format JSON strict suivant, sans aucun texte avant ou après :
{"question": "Ta question claire et précise ici ?", "answer": "la réponse courte exacte"}`;

  try {
    const raw = await askGroq(prompt, chatJid || 'quiz-gen', {
      useHistory: false,
      skipFactCheck: true,
      temperature: 0.7,
      maxTokens: 250
    });

    const jsonMatch = raw.match(/\{[\s\S]*\}/);
    if (!jsonMatch) return null;

    const parsed = JSON.parse(jsonMatch[0]);
    if (parsed?.question && parsed?.answer) {
      return {
        question: String(parsed.question).trim(),
        answer: String(parsed.answer).trim()
      };
    }
  } catch (error) {
    logger.warn({ error: error?.message }, 'Génération IA de quiz échouée, utilisation de la banque locale.');
  }

  return null;
}

async function startQuiz(chatJid, theme = '') {
  const now = Date.now();

  const existing = await db.execute({
    sql: `SELECT question, expires_at FROM active_quizzes WHERE group_jid = ?`,
    args: [chatJid]
  });

  if (existing.rows.length && Number(existing.rows[0].expires_at) > now) {
    return {
      success: false,
      message:
        '🧠 Un quiz est déjà actif dans cette conversation.\nRéponds avec Xreponse avant d’en lancer un autre.'
    };
  }

  const aiQuiz = await generateDynamicQuizQuestion(theme, chatJid);
  const selected =
    aiQuiz || fallbackQuizQuestions[Math.floor(Math.random() * fallbackQuizQuestions.length)];

  await db.execute({
    sql: `INSERT INTO active_quizzes
            (group_jid, question, answer, created_at, expires_at)
          VALUES (?, ?, ?, ?, ?)
          ON CONFLICT(group_jid) DO UPDATE SET
            question = excluded.question,
            answer = excluded.answer,
            created_at = excluded.created_at,
            expires_at = excluded.expires_at`,
    args: [chatJid, selected.question, selected.answer, now, now + 120000]
  });

  return {
    success: true,
    message:
      '╭━━〔 🧠 𝗦𝗜𝗧𝗥𝗜-𝗡𝗘𝗟 𝗤𝗨𝗜𝗭 〕━━╮\n\n' +
      `${selected.question}\n\n` +
      '⏳ Temps : 2 minutes\n' +
      '🎁 Récompense : 30 XCoins + 20 XP\n\n' +
      'Réponds avec : Xreponse ta réponse\n\n' +
      '╰━━━━━━━━━━━━━━━━━━━━━━╯\n\n' +
      SIGNATURE
  };
}

async function answerQuiz(chatJid, userJid, answer) {
  const now = Date.now();
  const submitted = normalizeAnswer(answer);

  if (!submitted) {
    return { success: false, message: 'Indique ta réponse après Xreponse.' };
  }

  if (!userJid) {
    return { success: false, message: 'Impossible d’identifier le participant.' };
  }

  const existing = await db.execute({
    sql: `SELECT question, answer, expires_at FROM active_quizzes WHERE group_jid = ?`,
    args: [chatJid]
  });

  if (!existing.rows.length) {
    return { success: false, message: 'Aucun quiz actif. Lance Xquiz pour commencer.' };
  }

  const quiz = existing.rows[0];

  if (Number(quiz.expires_at) <= now) {
    await db.execute({
      sql: `DELETE FROM active_quizzes WHERE group_jid = ? AND expires_at <= ?`,
      args: [chatJid, now]
    });

    return {
      success: false,
      message: `⌛ Le temps du quiz est écoulé ! La bonne réponse était : ${quiz.answer}.\nLance un nouveau Xquiz.`
    };
  }

  let isCorrect = isAnswerCloseEnough(submitted, quiz.answer);

  if (!isCorrect && CONFIG.groqKey) {
    try {
      const checkPrompt = `Question posée : "${quiz.question}"
Réponse attendue : "${quiz.answer}"
Réponse du joueur : "${answer}"
La réponse du joueur est-elle factuellement juste et équivalente (même avec une variante d'orthographe, de langue ou un synonyme officiel) ? Réponds UNIQUEMENT par OUI ou NON.`;

      const verdict = await askGroq(checkPrompt, 'quiz-judge', {
        useHistory: false,
        skipFactCheck: true,
        temperature: 0.1,
        maxTokens: 10
      });

      if (/^oui\b/i.test(verdict.trim())) {
        isCorrect = true;
      }
    } catch {
      // On garde le résultat de la comparaison locale.
    }
  }

  if (!isCorrect) {
    return { success: false, message: '❌ Mauvaise réponse. Réfléchis bien et réessaie !' };
  }

  const claimed = await db.execute({
    sql: `DELETE FROM active_quizzes
          WHERE group_jid = ? AND expires_at > ?
          RETURNING group_jid`,
    args: [chatJid, now]
  });

  if (!claimed.rows.length) {
    return { success: false, message: 'Ce quiz vient déjà d’être remporté.' };
  }

  const user = await addRewards(userJid, 30, 20);

  return {
    success: true,
    coins: Number(user.coins),
    xp: Number(user.xp),
    message:
      '╭━━〔 🏆 𝗩𝗜𝗖𝗧𝗢𝗜𝗥𝗘 〕━━╮\n\n' +
      '       +30 XCoins 💰\n' +
      '       +20 XP ⭐\n\n' +
      `Bonne réponse (${quiz.answer}) ! Tu remportes le quiz.\n\n` +
      `Ton solde : ${Number(user.coins)} XCoins\n` +
      `Ton XP : ${Number(user.xp)}\n\n` +
      '╰━━━━━━━━━━━━━━━━━━━━━━╯\n\n' +
      SIGNATURE
  };
}

// ------------------------------------------------------------
// 23. RECHERCHE D'IMAGES INTELLIGENTE (ANILIST EXCLUSIF & PIXABAY PHOTOS)
// ------------------------------------------------------------

async function downloadImageBuffer(url) {
  if (!/^https?:\/\//i.test(String(url))) {
    throw new Error('Adresse d’image non valide.');
  }

  const response = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 20000,
    maxContentLength: CONFIG.maxImageBytes,
    maxBodyLength: CONFIG.maxImageBytes,
    headers: {
      'User-Agent': 'SitriNelBot/1.0 (https://github.com/sitri-nel; contact@sitri-nel.bot)',
      Accept: 'image/png,image/jpeg,image/webp,image/gif,*/*;q=0.8'
    },
    validateStatus: status => status === 200
  });

  const contentType = String(response.headers['content-type'] || '').toLowerCase();

  if (!contentType.startsWith('image/')) {
    throw new Error('La ressource reçue n’est pas une image.');
  }

  const buffer = Buffer.from(response.data);

  if (!buffer.length || buffer.length > CONFIG.maxImageBytes) {
    throw new Error('Taille de l’image non autorisée.');
  }

  return { buffer, contentType };
}

const MAX_IMAGES_PER_REQUEST = 5;

function parseImageRequest(raw = '') {
  const text = String(raw).trim();
  const match = text.match(/^([\s\S]*?)[\s-]+(\d{1,2})$/);

  if (!match || !match[1].trim()) {
    return { query: text, count: 1 };
  }

  const count = Math.min(
    Math.max(parseInt(match[2], 10) || 1, 1),
    MAX_IMAGES_PER_REQUEST
  );

  return { query: match[1].trim(), count };
}

const norm = (s) =>
  (s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");

async function anilist(query, variables) {
  const res = await fetch("https://graphql.anilist.co", {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  return (await res.json())?.data;
}

const BLOCKED_IMAGE_HOST_OR_PATH = /(?:pixabay\.com\/get\/|commons\.wikimedia\.org\/.*(?:fresco|painting|portrait_of|stamp|pcb)|upload\.wikimedia\.org\/wikipedia\/commons\/thumb\/.*(?:120px|150px|200px)|lookaside|placeholder|avatar|icon|logo_placeholder)/i;

function isValidImageUrl(url = '') {
  const clean = String(url || '').trim();
  if (!/^https?:\/\//i.test(clean)) return false;
  if (BLOCKED_IMAGE_HOST_OR_PATH.test(clean)) return false;
  return true;
}

function classifyImageQuery(raw = '') {
  const clean = String(raw || '').trim();
  const n = norm(clean);

  const animeSignals = [
    'luffy', 'zoro', 'sanji', 'nami', 'kaido', 'shanks', 'gear 5', 'gear5', 'nika',
    'goku', 'vegeta', 'gohan', 'broly', 'piccolo', 'ultra instinct', 'ui', 'mui', 'super saiyan', 'ssj',
    'naruto', 'sasuke', 'madara', 'rikudo', 'itachi', 'obito', 'kakashi', 'hashirama', 'uchiha',
    'ichigo', 'aizen', 'bankai', 'zaraki', 'byakuya', 'rukia', 'soi fon',
    'gojo', 'sukuna', 'megumi', 'itadori', 'toji', 'yuta',
    'tanjiro', 'nezuko', 'zenitsu', 'inosuke', 'muzan',
    'levi', 'eren', 'mikasa', 'gon', 'killua', 'kurapika', 'hisoka',
    'asta', 'yuno', 'deku', 'bakugo', 'denji', 'makima', 'power',
    'anime', 'manga', 'bankai', 'shikai', 'domain expansion', 'haki', 'nen', 'chakra', 'saiyan'
  ];

  const isAnime = animeSignals.some(sig => n.includes(sig));

  const entitySignals = [
    'drake', 'messi', 'ronaldo', 'neymar', 'mbappe', 'beyonce', 'rihanna', 'eminem', 'weeknd',
    'stade', 'stadium', 'drapeau', 'flag', 'logo', 'pays', 'country', 'capitale', 'ville', 'city',
    'tour eiffel', 'louvre', 'real madrid', 'barcelona', 'psg', 'chelsea', 'arsenal', 'manchester'
  ];

  const isNamedEntity = entitySignals.some(sig => n.includes(sig)) || / [A-Z][a-z]{2,} /.test(clean);

  return {
    isAnime,
    isNamedEntity,
    isGenericPhoto: !isAnime && !isNamedEntity
  };
}

function extractMainAnimeCharacter(cleanTerme = '') {
  const n = norm(cleanTerme);
  const knownCharacters = [
    { key: 'luffy', query: 'Monkey D. Luffy' },
    { key: 'zoro', query: 'Roronoa Zoro' },
    { key: 'sanji', query: 'Vinsmoke Sanji' },
    { key: 'shanks', query: 'Shanks' },
    { key: 'kaido', query: 'Kaido' },
    { key: 'goku', query: 'Son Goku' },
    { key: 'vegeta', query: 'Vegeta' },
    { key: 'gohan', query: 'Son Gohan' },
    { key: 'broly', query: 'Broly' },
    { key: 'piccolo', query: 'Piccolo' },
    { key: 'madara', query: 'Madara Uchiha' },
    { key: 'sasuke', query: 'Sasuke Uchiha' },
    { key: 'naruto', query: 'Naruto Uzumaki' },
    { key: 'itachi', query: 'Itachi Uchiha' },
    { key: 'obito', query: 'Obito Uchiha' },
    { key: 'kakashi', query: 'Kakashi Hatake' },
    { key: 'ichigo', query: 'Ichigo Kurosaki' },
    { key: 'aizen', query: 'Sosuke Aizen' },
    { key: 'gojo', query: 'Satoru Gojo' },
    { key: 'sukuna', query: 'Ryomen Sukuna' },
    { key: 'levi', query: 'Levi Ackerman' },
    { key: 'eren', query: 'Eren Yeager' },
    { key: 'gon', query: 'Gon Freecss' },
    { key: 'killua', query: 'Killua Zoldyck' },
    { key: 'tanjiro', query: 'Tanjiro Kamado' },
    { key: 'nezuko', query: 'Nezuko Kamado' },
    { key: 'asta', query: 'Asta' },
    { key: 'deku', query: 'Izuku Midoriya' },
    { key: 'denji', query: 'Denji' },
    { key: 'makima', query: 'Makima' }
  ];

  const found = knownCharacters.find(item => n.includes(item.key));
  if (found) return found.query;

  return cleanTerme
    .replace(/ (en forme|forme|mode|version|gear\s*\d+|ultra\s*instinct|ui|mui|super\s*saiyan|ssj\d*|bankai|shikai|rikudo) /gi, ' ')
    .replace(/\s+/g, ' ')
    .trim() || cleanTerme;
}

async function fetchMediaWikiThumbnails(domain, searchQuery, limit = 4, labelSuffix = '') {
  const items = [];
  try {
    const res = await axios.get(`https://${domain}/api.php`, {
      params: {
        action: 'query',
        generator: 'search',
        gsrsearch: searchQuery,
        gsrlimit: limit,
        prop: 'pageimages',
        piprop: 'thumbnail',
        pithumbsize: 1000,
        format: 'json'
      },
      headers: {
        'User-Agent': 'SitriNelBot/2.0 (https://github.com/sitri-nel; contact@sitri-nel.bot)'
      },
      timeout: 5500
    });

    const pages = Object.values(res.data?.query?.pages || {});
    for (const p of pages) {
      const imgUrl = p?.thumbnail?.source;
      if (isValidImageUrl(imgUrl) && !items.some(i => i.url === imgUrl)) {
        items.push({
          url: imgUrl,
          label: `${p.title || searchQuery}${labelSuffix}`,
          verse: domain.replace('.fandom.com', '').replace('.wikipedia.org', '').toUpperCase()
        });
      }
    }
  } catch {
    // Continuer
  }
  return items;
}

async function fetchTavilyVisuals(searchQuery, label, verse, limit = 5) {
  const items = [];
  try {
    const headers = { 'Content-Type': 'application/json' };
    if (CONFIG.tavilyKey) {
      headers.Authorization = `Bearer ${CONFIG.tavilyKey}`;
    } else {
      headers['X-Tavily-Access-Mode'] = 'keyless';
    }

    const res = await axios.post(
      'https://api.tavily.com/search',
      {
        query: searchQuery,
        search_depth: 'advanced',
        include_images: true,
        max_results: limit
      },
      { headers, timeout: 6000 }
    );

    for (const img of (res.data?.images || [])) {
      const imgUrl = typeof img === 'string' ? img : img?.url;
      if (isValidImageUrl(imgUrl) && !items.some(i => i.url === imgUrl)) {
        items.push({
          url: imgUrl,
          label,
          verse
        });
      }
    }
  } catch {
    // Continuer
  }
  return items;
}

async function collectAnimeImages(rawQuery, count = 1) {
  const cleanTerme = normalizeAnimeQuery(rawQuery);
  const coreCharacter = extractMainAnimeCharacter(cleanTerme);
  const results = [];

  for (const q of [...new Set([cleanTerme, coreCharacter])]) {
    if (!q || results.length >= count) break;
    try {
      const d = await anilist(
        `query ($s: String, $n: Int) { Page(perPage: $n) { characters(search: $s) {
          name { full native alternative } image { large }
          media(perPage: 1) { nodes { title { romaji } } } } } }`,
        { s: q, n: Math.max(count * 3, 6) }
      );
      const chars = d?.Page?.characters || [];
      for (const c of chars) {
        if (results.length >= count) break;
        const imgUrl = c?.image?.large;
        if (isValidImageUrl(imgUrl) && !results.some(r => r.url === imgUrl)) {
          results.push({
            url: imgUrl,
            label: `${c?.name?.full || cleanTerme}${cleanTerme.toLowerCase() !== (c?.name?.full || '').toLowerCase() ? ` — ${cleanTerme}` : ''}`,
            verse: c?.media?.nodes?.[0]?.title?.romaji || 'AniList'
          });
        }
      }
    } catch (e) {
      logger.warn({ error: e?.message }, 'AniList character lookup failed');
    }
  }

  const n = norm(cleanTerme);
  const fandomTargets = [];
  if (/luffy|gear\s*5|nika|one\s*piece|zoro|sanji|shanks|kaido/.test(n)) {
    fandomTargets.push('onepiece.fandom.com');
  }
  if (/goku|ultra\s*instinct|ui|mui|vegeta|gohan|broly|dragon\s*ball/.test(n)) {
    fandomTargets.push('dragonball.fandom.com');
  }
  if (/madara|rikudo|naruto|sasuke|itachi|obito|kakashi|uchiha/.test(n)) {
    fandomTargets.push('naruto.fandom.com');
  }
  if (/ichigo|aizen|bankai|bleach|zaraki|byakuya/.test(n)) {
    fandomTargets.push('bleach.fandom.com');
  }
  if (/gojo|sukuna|megumi|itadori|jujutsu/.test(n)) {
    fandomTargets.push('jujutsu-kaisen.fandom.com');
  }

  for (const domain of fandomTargets.slice(0, 2)) {
    if (results.length >= count) break;
    const wikiHits = await fetchMediaWikiThumbnails(domain, cleanTerme, 4, '');
    for (const hit of wikiHits) {
      if (results.length >= count) break;
      if (!results.some(r => r.url === hit.url)) {
        results.push(hit);
      }
    }
  }

  if (results.length < count) {
    const webAnimeHits = await fetchTavilyVisuals(
      `${cleanTerme} anime official artwork OR character`,
      cleanTerme,
      'Anime Visual',
      6
    );
    for (const hit of webAnimeHits) {
      if (results.length >= count) break;
      if (!results.some(r => r.url === hit.url)) {
        results.push(hit);
      }
    }
  }

  return results.slice(0, count);
}

async function collectEntityOrWorldImages(rawQuery, count = 1) {
  const cleanTerme = String(rawQuery || '').trim();
  const n = norm(cleanTerme);
  const results = [];

  const searchTerm = n === 'drake' ? 'Drake rapper artist official' : cleanTerme;

  for (const lang of ['en', 'fr']) {
    if (results.length >= count) break;
    const wikiHits = await fetchMediaWikiThumbnails(`${lang}.wikipedia.org`, searchTerm, 4, '');
    for (const hit of wikiHits) {
      if (results.length >= count) break;
      if (!results.some(r => r.url === hit.url)) {
        results.push(hit);
      }
    }
  }

  if (results.length < count) {
    const queryBoost =
      /logo|marque|brand/.test(n) ? `${cleanTerme} logo high resolution` :
      /stade|stadium/.test(n) ? `${cleanTerme} stadium photo` :
      /pays|drapeau|flag|capitale/.test(n) ? `${cleanTerme} country flag landmark` :
      n === 'drake' ? 'Drake musician portrait concert' :
      `${cleanTerme} official photo`;

    const webHits = await fetchTavilyVisuals(queryBoost, cleanTerme, 'Web Search', 6);
    for (const hit of webHits) {
      if (results.length >= count) break;
      if (!results.some(r => r.url === hit.url)) {
        results.push(hit);
      }
    }
  }

  if (results.length < count && CONFIG.pixabayKey && n !== 'drake') {
    try {
      const url = `https://pixabay.com/api/?key=${CONFIG.pixabayKey}&q=${encodeURIComponent(cleanTerme)}&image_type=all&safesearch=true&per_page=${Math.max(count * 3, 6)}`;
      const json = await (await fetch(url)).json();
      for (const h of (json.hits || [])) {
        if (results.length >= count) break;
        const imgUrl = h.largeImageURL || h.webformatURL;
        if (isValidImageUrl(imgUrl) && !results.some(r => r.url === imgUrl)) {
          results.push({
            url: imgUrl,
            label: cleanTerme,
            verse: 'Pixabay'
          });
        }
      }
    } catch {
      // Continuer
    }
  }

  return results.slice(0, count);
}

async function collectPhotos(terme, nombre = 1) {
  const cleanTerme = String(terme).trim();
  const results = [];

  if (CONFIG.pixabayKey) {
    try {
      const url = `https://pixabay.com/api/?key=${CONFIG.pixabayKey}&q=${encodeURIComponent(cleanTerme)}&image_type=photo&safesearch=true&per_page=${Math.max(nombre * 3, 8)}`;
      const json = await (await fetch(url)).json();
      for (const h of (json.hits || [])) {
        if (results.length >= nombre) break;
        const imgUrl = h.largeImageURL || h.webformatURL;
        if (isValidImageUrl(imgUrl) && !results.some(r => r.url === imgUrl)) {
          results.push({
            url: imgUrl,
            label: cleanTerme,
            verse: 'Pixabay'
          });
        }
      }
    } catch {
      // Continuer
    }
  }

  if (results.length < nombre) {
    const extra = await collectEntityOrWorldImages(cleanTerme, nombre - results.length);
    for (const item of extra) {
      if (results.length >= nombre) break;
      if (!results.some(r => r.url === item.url)) {
        results.push(item);
      }
    }
  }

  return results.slice(0, nombre);
}

function normalizeAnimeQuery(raw = '') {
  return String(raw)
    .replace(/^(image|affiche|cover|poster|wallpaper|fond d['’]ecran)\s+(de\s+|d['’]|du\s+|des\s+)?(anime\s+|manga\s+)?/i, '')
    .replace(/\buchiwa\b/gi, 'Uchiha')
    .replace(/ kirua /gi, 'Killua')
    .replace(/ livai /gi, 'Levi')
    .replace(/ sangoku /gi, 'Son Goku')
    .replace(/ mikey\s+sano /gi, 'Manjiro Sano')
    .replace(/ draken /gi, 'Ken Ryuguji')
    .trim();
}

async function collectImageCandidates(terme, nombre = 1) {
  const cleanTerme = normalizeAnimeQuery(terme);
  const kind = classifyImageQuery(cleanTerme);

  if (kind.isAnime) {
    const animeHits = await collectAnimeImages(cleanTerme, nombre);
    if (animeHits.length) return animeHits;
  }

  if (kind.isNamedEntity) {
    const entityHits = await collectEntityOrWorldImages(cleanTerme, nombre);
    if (entityHits.length) return entityHits;
  }

  const animeFallback = await collectAnimeImages(cleanTerme, nombre);
  if (animeFallback.length) return animeFallback;

  const entityFallback = await collectEntityOrWorldImages(cleanTerme, nombre);
  if (entityFallback.length) return entityFallback;

  return await collectPhotos(cleanTerme, nombre);
}

async function searchImage(jid, message, rawQuery) {
  const parsed = parseImageRequest(rawQuery);
  const query = parsed.query.trim();
  const count = parsed.count;

  if (!query) {
    await sendReply(
      jid,
      'Utilisation :\n• Ximg Naruto\n• Ximg Lelouch\n• Ximg photo lion 2',
      message
    );
    return false;
  }

  await sendReply(jid, '🔎 Recherche de visuels en cours...', message);

  const isExplicitPhoto = /^photo\b/i.test(query);
  const cleanPhotoQuery = query.replace(/^photo\s+/i, '').trim();

  let found = isExplicitPhoto
    ? await collectPhotos(cleanPhotoQuery || query, count)
    : await collectImageCandidates(query, count);

  if (isExplicitPhoto && (!found || !found.length)) {
    found = await collectEntityOrWorldImages(cleanPhotoQuery || query, count);
  }

  if (!found || !found.length) {
    await sendReply(
      jid,
      `Aucun visuel trouvé pour "${cleanPhotoQuery || query}". Réessaie avec un mot-clé plus précis.`,
      message
    );
    return false;
  }

  let sent = 0;

  for (const item of found) {
    if (sent >= count) break;

    try {
      const downloaded = await downloadImageBuffer(item.url);
      const counter = count > 1 ? ` (${sent + 1}/${count})` : '';
      const verseLine = item.verse && item.verse !== item.label ? `\n🌌 𝗩𝗘𝗥𝗦𝗘 : ${item.verse}` : '';

      await sock.sendMessage(
        jid,
        {
          image: downloaded.buffer,
          mimetype: downloaded.contentType,
          caption: `🖼️ 𝗥𝗘𝗖𝗛𝗘𝗥𝗖𝗛𝗘 : ${item.label}${counter}${verseLine}\n\n${SIGNATURE}`
        },
        { quoted: message }
      );

      sent += 1;
    } catch (error) {
      logger.warn({ err: error }, 'Image trouvée mais non téléchargeable.');
    }
  }

  if (!sent) {
    await sendReply(
      jid,
      'Les résultats ont été trouvés, mais aucune image n’a pu être téléchargée.',
      message
    );
    return false;
  }

  if (sent < count) {
    await sendReply(jid, `Seulement ${sent} image(s) trouvée(s) sur ${count} demandée(s).`, message);
  }

  return true;
}

function describeCloudflareError(error) {
  const status = error?.response?.status;
  let apiMessage = '';

  try {
    const raw = error?.response?.data;
    const text = raw ? Buffer.from(raw).toString('utf8') : '';
    apiMessage = JSON.parse(text)?.errors?.[0]?.message || '';
  } catch {
    apiMessage = '';
  }

  const hints = {
    401: 'Jeton refusé : vérifie CLOUDFLARE_API_TOKEN.',
    403: 'Le jeton n’a pas l’autorisation Workers AI.',
    404: 'Compte ou modèle introuvable : vérifie CLOUDFLARE_ACCOUNT_ID.',
    429: 'Quota Cloudflare atteint pour le moment.'
  };

  return [
    status ? `Code ${status}.` : '',
    hints[status] || '',
    apiMessage,
    status ? '' : error?.message || ''
  ]
    .filter(Boolean)
    .join(' ');
}

async function generateImage(jid, message, prompt) {
  if (!CONFIG.cloudflareToken || !CONFIG.cloudflareAccountId) {
    await sendReply(
      jid,
      '⚠️ La génération nécessite CLOUDFLARE_API_TOKEN et CLOUDFLARE_ACCOUNT_ID dans Railway.',
      message
    );
    return false;
  }

  if (!prompt || !prompt.trim()) {
    await sendReply(
      jid,
      'Utilisation : Ximg create un dragon futuriste dans une ville cyberpunk',
      message
    );
    return false;
  }

  await sendReply(jid, '🎨 𝗖𝗥𝗘́𝗔𝗧𝗜𝗢𝗡 𝗩𝗜𝗦𝗨𝗘𝗟𝗟𝗘\nJe prépare ton image...', message);

  try {
    const endpoint =
      `https://api.cloudflare.com/client/v4/accounts/${CONFIG.cloudflareAccountId}/ai/run/@cf/black-forest-labs/flux-1-schnell`;

    const response = await axios.post(
      endpoint,
      { prompt: prompt.trim() },
      {
        headers: {
          Authorization: `Bearer ${CONFIG.cloudflareToken}`,
          'Content-Type': 'application/json'
        },
        responseType: 'arraybuffer',
        timeout: 120000,
        maxContentLength: 20 * 1024 * 1024,
        maxBodyLength: 20 * 1024 * 1024
      }
    );

    const contentType = String(response.headers['content-type'] || '').toLowerCase();

    let buffer;
    let mimetype = 'image/png';

    if (contentType.startsWith('image/')) {
      buffer = Buffer.from(response.data);
      mimetype = contentType.split(';')[0];
    } else {
      const json = JSON.parse(Buffer.from(response.data).toString('utf8'));
      const base64 = json?.result?.image || json?.image;

      if (!base64) {
        throw new Error(`Cloudflare : ${json?.errors?.[0]?.message || 'réponse sans image'}`);
      }

      buffer = Buffer.from(base64, 'base64');
      if (buffer[0] === 0xff && buffer[1] === 0xd8) mimetype = 'image/jpeg';
    }

    if (!buffer.length || buffer.length > CONFIG.maxImageBytes) {
      throw new Error('Image générée de taille invalide.');
    }

    await sock.sendMessage(
      jid,
      {
        image: buffer,
        mimetype,
        caption: `✨ 𝗜𝗠𝗔𝗚𝗘 𝗚𝗘́𝗡𝗘́𝗥𝗘́𝗘\n\n${SIGNATURE}`
      },
      { quoted: message }
    );

    return true;
  } catch (error) {
    const detail = describeCloudflareError(error);
    logger.error({ status: error?.response?.status, detail, error: error?.message }, 'Erreur de génération Cloudflare.');
    await sendReply(jid, `⚠️ La génération a échoué.\n${detail || error?.message || ''}`, message);
    return false;
  }
}

// ------------------------------------------------------------
// 23 bis. STICKER (XS), IMAGE DEPUIS STICKER (XI), VUE UNIQUE & AUDIO/VIDÉO
// ------------------------------------------------------------

function extractImageOrStickerPayload(message, expectedKind = 'any') {
  const quotedCtx = getQuotedMessage(message);
  let target = quotedCtx?.quotedMessage || unwrapContent(message);

  if (!target) return null;

  for (let i = 0; i < 6; i++) {
    if (target.viewOnceMessage?.message) {
      target = target.viewOnceMessage.message;
    } else if (target.viewOnceMessageV2?.message) {
      target = target.viewOnceMessageV2.message;
    } else if (target.viewOnceMessageV2Extension?.message) {
      target = target.viewOnceMessageV2Extension.message;
    } else if (target.ephemeralMessage?.message) {
      target = target.ephemeralMessage.message;
    } else if (target.documentWithCaptionMessage?.message) {
      target = target.documentWithCaptionMessage.message;
    } else {
      break;
    }
  }

  if ((expectedKind === 'any' || expectedKind === 'image') && target.imageMessage) {
    return {
      kind: 'image',
      media: target.imageMessage,
      quotedCtx
    };
  }

  if ((expectedKind === 'any' || expectedKind === 'sticker') && target.stickerMessage) {
    return {
      kind: 'sticker',
      media: target.stickerMessage,
      quotedCtx
    };
  }

  return null;
}

async function downloadTargetMediaBuffer(message, expectedKind) {
  const payload = extractImageOrStickerPayload(message, expectedKind);
  if (!payload) return null;

  if (typeof Baileys.downloadMediaMessage !== 'function') {
    throw new Error('downloadMediaMessage indisponible dans Baileys.');
  }

  const { quotedCtx, kind, media } = payload;
  const targetMessageObj = quotedCtx?.stanzaId
    ? {
        key: {
          remoteJid: quotedCtx.remoteJid || message?.key?.remoteJid,
          fromMe: Boolean(quotedCtx.participant && isBotParticipant(quotedCtx.participant)),
          id: quotedCtx.stanzaId,
          participant: quotedCtx.participant
        },
        message: quotedCtx.quotedMessage
      }
    : message;

  const buffer = await Baileys.downloadMediaMessage(
    targetMessageObj,
    'buffer',
    {},
    {
      logger: baileysLogger,
      reuploadRequest: sock.updateMediaMessage
    }
  );

  if (!buffer || !buffer.length) {
    throw new Error('Buffer média vide.');
  }

  return { buffer, kind, media };
}

function isValidWebpBuffer(buf) {
  return (
    Buffer.isBuffer(buf) &&
    buf.length > 12 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  );
}

async function runBinaryImageConvert(inputBuffer, inExt, outExt, extraArgs = []) {
  const { execFile } = await import('child_process');
  const { promisify } = await import('util');
  const execFileAsync = promisify(execFile);
  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const tmpIn = path.join(ROOT_DIR, `tmp_${stamp}.${inExt}`);
  const tmpOut = path.join(ROOT_DIR, `tmp_${stamp}.${outExt}`);
  try {
    await fs.promises.writeFile(tmpIn, inputBuffer);
    for (const bin of ['ffmpeg', 'magick', 'convert']) {
      try {
        const args =
          bin === 'ffmpeg'
            ? ['-y', '-i', tmpIn, ...extraArgs, tmpOut]
            : [tmpIn, ...extraArgs, tmpOut];
        await execFileAsync(bin, args, { timeout: 15000 });
        const outBuf = await fs.promises.readFile(tmpOut);
        if (outBuf && outBuf.length > 0) return outBuf;
      } catch {
        // Essayer le binaire suivant
      }
    }
    return null;
  } finally {
    fs.promises.unlink(tmpIn).catch(() => {});
    fs.promises.unlink(tmpOut).catch(() => {});
  }
}

async function encodeBufferForSticker(inputBuffer) {
  if (isValidWebpBuffer(inputBuffer)) {
    return inputBuffer;
  }

  // 1. Essayer @napi-rs/canvas
  if (createCanvasFn && loadImageFn) {
    try {
      const img = await loadImageFn(inputBuffer);
      const size = 512;
      const canvas = createCanvasFn(size, size);
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, size, size);

      const scale = Math.min(size / img.width, size / img.height);
      const drawW = Math.round(img.width * scale);
      const drawH = Math.round(img.height * scale);
      const offsetX = Math.round((size - drawW) / 2);
      const offsetY = Math.round((size - drawH) / 2);

      ctx.drawImage(img, offsetX, offsetY, drawW, drawH);
      const webpBuf = await canvas.encode('webp');
      if (isValidWebpBuffer(webpBuf)) return webpBuf;
    } catch {
      // Essayer sharp / ffmpeg
    }
  }

  // 2. Essayer sharp
  try {
    const sharpMod = await import('sharp');
    const sharpFn = sharpMod.default || sharpMod;
    const webpBuf = await sharpFn(inputBuffer)
      .resize(512, 512, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .webp({ quality: 82 })
      .toBuffer();
    if (isValidWebpBuffer(webpBuf)) return webpBuf;
  } catch {
    // Essayer ffmpeg / ImageMagick
  }

  // 3. Essayer ffmpeg / ImageMagick
  const binWebp = await runBinaryImageConvert(inputBuffer, 'img', 'webp', [
    '-vf',
    'scale=512:512:force_original_aspect_ratio=decrease,pad=512:512:(ow-iw)/2:(oh-ih)/2:color=0x00000000',
    '-vcodec',
    'libwebp',
    '-lossless',
    '0',
    '-q:v',
    '80',
    '-loop',
    '0',
    '-an',
    '-vsync',
    '0'
  ]);
  if (isValidWebpBuffer(binWebp)) return binWebp;

  // 4. Essayer l'API publique freeconvert / cloud / ezgif / wsrv.nl
  try {
    const FormDataMod = await import('form-data').catch(() => null);
    if (FormDataMod?.default) {
      const form = new FormDataMod.default();
      form.append('file', inputBuffer, { filename: 'image.png', contentType: 'image/png' });
      const res = await axios.post('https://s2.ezgif.com/png-to-webp', form, {
        headers: form.getHeaders(),
        timeout: 12000
      });
      const match = String(res.data || '').match(/action="([^"]+)"/);
      if (match?.[1]) {
        const actionUrl = match[1].startsWith('http') ? match[1] : `https:${match[1]}`;
        const fileMatch = String(res.data || '').match(/name="file"\s+value="([^"]+)"/);
        if (fileMatch?.[1]) {
          const convRes = await axios.post(
            actionUrl,
            `file=${encodeURIComponent(fileMatch[1])}&convert=Convert+PNG+to+WebP!`,
            { headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, timeout: 12000 }
          );
          const outMatch = String(convRes.data || '').match(/src="(\/\/[^"]+\.webp)"/);
          if (outMatch?.[1]) {
            const dl = await axios.get(`https:${outMatch[1]}`, { responseType: 'arraybuffer', timeout: 12000 });
            const webpBuf = Buffer.from(dl.data);
            if (isValidWebpBuffer(webpBuf)) return webpBuf;
          }
        }
      }
    }
  } catch {
    // Repli
  }

  throw new Error('Encodeur WebP manquant sur le serveur (ajoute "sharp" dans package.json).');
}

async function decodeStickerToPngBuffer(stickerBuffer) {
  if (createCanvasFn && loadImageFn) {
    try {
      const img = await loadImageFn(stickerBuffer);
      const canvas = createCanvasFn(img.width || 512, img.height || 512);
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      return canvas.toBuffer('image/png');
    } catch {
      // Essayer sharp / ffmpeg
    }
  }

  try {
    const sharpMod = await import('sharp');
    const sharpFn = sharpMod.default || sharpMod;
    return await sharpFn(stickerBuffer).png().toBuffer();
  } catch {
    // Essayer ffmpeg / ImageMagick
  }

  const binPng = await runBinaryImageConvert(stickerBuffer, 'webp', 'png');
  if (binPng && binPng.length > 0) return binPng;

  return stickerBuffer;
}

async function convertImageToSticker(jid, message) {
  try {
    const mediaResult = await downloadTargetMediaBuffer(message, 'image');
    if (!mediaResult?.buffer) {
      await sendReply(
        jid,
        '🖼️ Réponds à une image avec Xs (ou envoie une image avec la légende Xs) pour la transformer en sticker.',
        message
      );
      return true;
    }

    const stickerBuffer = await encodeBufferForSticker(mediaResult.buffer);

    await sock.sendMessage(
      jid,
      {
        sticker: stickerBuffer
      },
      { quoted: message }
    );
    return true;
  } catch (error) {
    logger.error({ error: error?.message }, 'Erreur conversion image -> sticker (Xs).');
    await sendReply(
      jid,
      `⚠️ Impossible de convertir cette image en sticker (${error?.message || 'erreur média'}).`,
      message
    );
    return true;
  }
}

function isAnimatedWebp(buffer) {
  try {
    return (
      Buffer.isBuffer(buffer) &&
      buffer.length > 21 &&
      buffer.toString('ascii', 0, 4) === 'RIFF' &&
      buffer.toString('ascii', 8, 12) === 'WEBP' &&
      buffer.toString('ascii', 12, 16) === 'VP8X' &&
      (buffer[20] & 0x02) === 0x02
    );
  } catch {
    return false;
  }
}

// Sticker animé : WebP -> GIF (sharp) -> MP4 (ffmpeg). Renvoie null si impossible.
async function convertAnimatedStickerToMp4(buffer) {
  let gifBuffer;
  try {
    const sharpMod = await import('sharp');
    const sharpFn = sharpMod.default || sharpMod;
    gifBuffer = await sharpFn(buffer, { animated: true }).gif().toBuffer();
  } catch {
    return null;
  }

  const { execFile } = await import('child_process');
  const { promisify } = await import('util');
  const run = promisify(execFile);

  let ffmpegBin = 'ffmpeg';
  try {
    const ffmpegStatic = await import('ffmpeg-static');
    if (ffmpegStatic.default) ffmpegBin = ffmpegStatic.default;
  } catch {
    // On garde ffmpeg du système
  }

  const base = path.join(os.tmpdir(), `xi_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`);
  const gifPath = `${base}.gif`;
  const mp4Path = `${base}.mp4`;

  try {
    fs.writeFileSync(gifPath, gifBuffer);
    await run(
      ffmpegBin,
      [
        '-y', '-i', gifPath,
        '-movflags', 'faststart',
        '-pix_fmt', 'yuv420p',
        '-vf', 'scale=trunc(iw/2)*2:trunc(ih/2)*2',
        mp4Path
      ],
      { timeout: 30000 }
    );
    const out = fs.readFileSync(mp4Path);
    return out.length ? out : null;
  } catch {
    return null;
  } finally {
    for (const f of [gifPath, mp4Path]) {
      try { fs.unlinkSync(f); } catch {}
    }
  }
}

async function convertStickerToImage(jid, message) {
  try {
    const mediaResult = await downloadTargetMediaBuffer(message, 'sticker');
    if (!mediaResult?.buffer) {
      await sendReply(
        jid,
        '🧩 Réponds à un sticker avec Xi pour le transformer en image.',
        message
      );
      return true;
    }

    if (isAnimatedWebp(mediaResult.buffer)) {
      const videoBuffer = await convertAnimatedStickerToMp4(mediaResult.buffer);
      if (videoBuffer) {
        await sock.sendMessage(
          jid,
          {
            video: videoBuffer,
            mimetype: 'video/mp4',
            gifPlayback: true,
            caption: `🎞️ 𝗦𝗧𝗜𝗖𝗞𝗘𝗥 𝗔𝗡𝗜𝗠𝗘́ 𝗘𝗡 𝗩𝗜𝗗𝗘́𝗢\n\n${SIGNATURE}`
          },
          { quoted: message }
        );
        return true;
      }
      // Sinon : repli sur la première image du sticker
    }

    const pngBuffer = await decodeStickerToPngBuffer(mediaResult.buffer);

    await sock.sendMessage(
      jid,
      {
        image: pngBuffer,
        mimetype: 'image/png',
        caption: `🖼️ 𝗦𝗧𝗜𝗖𝗞𝗘𝗥 𝗘𝗡 𝗜𝗠𝗔𝗚𝗘\n\n${SIGNATURE}`
      },
      { quoted: message }
    );
    return true;
  } catch (error) {
    logger.error({ error: error?.message }, 'Erreur conversion sticker -> image (Xi).');
    await sendReply(
      jid,
      `⚠️ Impossible de convertir ce sticker en image (${error?.message || 'erreur média'}).`,
      message
    );
    return true;
  }
}

function extractViewOncePayload(message) {
  const quotedCtx = getQuotedMessage(message);
  let target = quotedCtx?.quotedMessage || unwrapContent(message);

  if (!target) return null;

  for (let i = 0; i < 6; i++) {
    if (target.viewOnceMessage?.message) {
      target = target.viewOnceMessage.message;
    } else if (target.viewOnceMessageV2?.message) {
      target = target.viewOnceMessageV2.message;
    } else if (target.viewOnceMessageV2Extension?.message) {
      target = target.viewOnceMessageV2Extension.message;
    } else if (target.ephemeralMessage?.message) {
      target = target.ephemeralMessage.message;
    } else if (target.documentWithCaptionMessage?.message) {
      target = target.documentWithCaptionMessage.message;
    } else {
      break;
    }
  }

  if (target.imageMessage) {
    return {
      kind: 'image',
      media: target.imageMessage,
      caption: target.imageMessage.caption || ''
    };
  }

  if (target.videoMessage) {
    return {
      kind: 'video',
      media: target.videoMessage,
      caption: target.videoMessage.caption || ''
    };
  }

  if (target.audioMessage) {
    return {
      kind: 'audio',
      media: target.audioMessage,
      caption: ''
    };
  }

  return null;
}

async function revealViewOnceMessage(jid, message) {
  const payload = extractViewOncePayload(message);

  if (!payload) {
    await sendReply(
      jid,
      '👁️ Réponds à un message en vue unique (photo, vidéo ou audio) avec Xv pour le dévoiler.',
      message
    );
    return false;
  }

  if (typeof Baileys.downloadMediaMessage !== 'function') {
    await sendReply(
      jid,
      '⚠️ Le téléchargement de média n’est pas disponible dans cette version de Baileys.',
      message
    );
    return false;
  }

  const quotedCtx = getQuotedMessage(message);
  const targetMessageObj = quotedCtx?.stanzaId
    ? {
        key: {
          remoteJid: quotedCtx.remoteJid || jid,
          fromMe: Boolean(quotedCtx.participant && isBotParticipant(quotedCtx.participant)),
          id: quotedCtx.stanzaId,
          participant: quotedCtx.participant
        },
        message: quotedCtx.quotedMessage
      }
    : message;

  try {
    const buffer = await Baileys.downloadMediaMessage(
      targetMessageObj,
      'buffer',
      {},
      {
        logger: baileysLogger,
        reuploadRequest: sock.updateMediaMessage
      }
    );

    if (!buffer || !buffer.length) {
      await sendReply(jid, '⚠️ Impossible de récupérer le contenu du média à vue unique.', message);
      return false;
    }

    const captionText = payload.caption
      ? `🔓 𝗩𝗨𝗘 𝗨𝗡𝗜𝗤𝗨𝗘 𝗗𝗘́𝗩𝗢𝗜𝗟𝗘́𝗘\n💬 Légende : ${payload.caption}\n\n${SIGNATURE}`
      : `🔓 𝗩𝗨𝗘 𝗨𝗡𝗜𝗤𝗨𝗘 𝗗𝗘́𝗩𝗢𝗜𝗟𝗘́𝗘\n\n${SIGNATURE}`;

    if (payload.kind === 'image') {
      await sock.sendMessage(
        jid,
        {
          image: buffer,
          mimetype: payload.media.mimetype || 'image/jpeg',
          caption: captionText
        },
        { quoted: message }
      );
    } else if (payload.kind === 'video') {
      await sock.sendMessage(
        jid,
        {
          video: buffer,
          mimetype: payload.media.mimetype || 'video/mp4',
          caption: captionText
        },
        { quoted: message }
      );
    } else if (payload.kind === 'audio') {
      await sock.sendMessage(
        jid,
        {
          audio: buffer,
          mimetype: payload.media.mimetype || 'audio/ogg; codecs=opus',
          ptt: Boolean(payload.media.ptt)
        },
        { quoted: message }
      );
      if (captionText) {
        await sendReply(jid, captionText, message);
      }
    }

    return true;
  } catch (error) {
    logger.error({ error: error?.message }, 'Erreur lors du dévoilement de vue unique (Xs).');
    await sendReply(
      jid,
      `⚠️ Impossible de dévoiler ce message à vue unique (${error?.message || 'erreur média'}).`,
      message
    );
    return false;
  }
}

async function searchYouTubeCandidates(query) {
  const clean = String(query || '').trim();
  if (!clean) return [];

  try {
    const res = await axios.get('https://www.youtube.com/results', {
      params: { search_query: clean },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8'
      },
      timeout: 8000
    });
    const html = String(res.data || '');
    const items = [];
    const videoRegex = /"videoRenderer":\{"videoId":"([A-Za-z0-9_-]{11})"[\s\S]*?"title":\{"runs":\[\{"text":"([^"]+)"\}/g;
    let m;
    while ((m = videoRegex.exec(html)) !== null && items.length < 5) {
      const videoId = m[1];
      const title = m[2].replace(/\u0026/g, '&').replace(/\"/g, '"');
      const url = `https://www.youtube.com/watch?v=${videoId}`;
      if (!items.some(i => i.url === url)) {
        items.push({ title, url });
      }
    }
    if (items.length) return items;
  } catch {
    // Fallback Tavily / DuckDuckGo
  }

  try {
    const headers = { 'Content-Type': 'application/json' };
    if (CONFIG.tavilyKey) {
      headers.Authorization = `Bearer ${CONFIG.tavilyKey}`;
    } else {
      headers['X-Tavily-Access-Mode'] = 'keyless';
    }
    const res = await axios.post(
      'https://api.tavily.com/search',
      {
        query: `${clean} youtube watch`,
        search_depth: 'basic',
        max_results: 5
      },
      { headers, timeout: 4500 }
    );
    const items = [];
    for (const r of (res.data?.results || [])) {
      const url = String(r.url || '');
      if (/youtube\.com\/watch\?v=|youtu\.be\//i.test(url)) {
        items.push({
          title: String(r.title || clean).replace(/\s*-\s*YouTube$/i, '').trim(),
          url
        });
      }
    }
    if (items.length) return items;
  } catch {
    // Fallback DuckDuckGo HTML
  }

  try {
    const res = await axios.get('https://html.duckduckgo.com/html/', {
      params: { q: `site:youtube.com/watch ${clean}` },
      headers: { 'User-Agent': 'Mozilla/5.0 (X11; Linux x86_64) SitriNelBot/1.0' },
      timeout: 5000
    });
    const html = String(res.data || '');
    const regex = /href="([^"]*youtube\.com\/watch\?v=[^"&]+|[^"]*youtu\.be\/[^"&]+)"[^>]*>([\s\S]*?)<\/a>/gi;
    const items = [];
    let match;
    while ((match = regex.exec(html)) !== null && items.length < 5) {
      const rawUrl = decodeURIComponent(match[1].replace(/^\/\/duckduckgo\.com\/l\/\?uddg=/, '').split('&')[0]);
      const title = match[2].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
      if (/^https?:\/\//i.test(rawUrl) && !items.some(i => i.url === rawUrl)) {
        items.push({ title: title || clean, url: rawUrl });
      }
    }
    return items;
  } catch {
    return [];
  }
}

function extractYouTubeId(url = '') {
  const match = String(url || '').match(
    /(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/|live\/)|youtu\.be\/)([A-Za-z0-9_-]{11})/i
  );
  return match ? match[1] : '';
}

async function resolveStreamUrl(videoUrl, mode = 'audio') {
  const videoId = extractYouTubeId(videoUrl);

  const cobaltTargets = [
    {
      url: 'https://api.cobalt.tools/',
      body: {
        url: videoUrl,
        downloadMode: mode === 'audio' ? 'audio' : 'auto',
        audioFormat: 'mp3',
        videoQuality: '480'
      }
    },
    {
      url: 'https://api.cobalt.tools/api/json',
      body: {
        url: videoUrl,
        downloadMode: mode === 'audio' ? 'audio' : 'auto',
        audioFormat: 'mp3',
        videoQuality: '480'
      }
    }
  ];

  for (const target of cobaltTargets) {
    try {
      const res = await axios.post(target.url, target.body, {
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json'
        },
        timeout: 12000
      });
      const streamUrl = res.data?.url || res.data?.picker?.[0]?.url;
      if (streamUrl && /^https?:\/\//i.test(streamUrl)) {
        return { streamUrl, kind: mode };
      }
    } catch {
      // Essayer le suivant
    }
  }

  if (videoId) {
    const pipedInstances = [
      'https://pipedapi.kavin.rocks',
      'https://pipedapi.adminforge.de',
      'https://pipedapi.moomoo.me'
    ];

    for (const base of pipedInstances) {
      try {
        const res = await axios.get(`${base}/streams/${videoId}`, {
          headers: { 'User-Agent': 'SitriNelBot/1.0' },
          timeout: 10000
        });

        const durationSec = Number(res.data?.duration || 0);
        if (mode === 'video' && durationSec > 180) {
          return { tooLong: true, durationSec };
        }

        if (mode === 'audio') {
          const audioStreams = (res.data?.audioStreams || [])
            .filter(s => s?.url && /^https?:\/\//i.test(s.url))
            .sort((a, b) => (b.bitrate || 0) - (a.bitrate || 0));
          if (audioStreams[0]?.url) {
            return {
              streamUrl: audioStreams[0].url,
              mime: audioStreams[0].mimeType || 'audio/mp4',
              kind: 'audio',
              durationSec
            };
          }
        } else {
          const videoStreams = (res.data?.videoStreams || [])
            .filter(s => s?.url && /^https?:\/\//i.test(s.url) && !s.videoOnly)
            .sort((a, b) => (parseInt(a.height, 10) || 480) - (parseInt(b.height, 10) || 480));
          if (videoStreams[0]?.url) {
            return {
              streamUrl: videoStreams[0].url,
              mime: videoStreams[0].mimeType || 'video/mp4',
              kind: 'video',
              durationSec
            };
          }
        }
      } catch {
        // Essayer l'instance suivante
      }
    }
  }

  if (videoId) {
    const invidiousInstances = [
      'https://inv.nadeko.net',
      'https://invidious.nerdvpn.de',
      'https://invidious.privacyredirect.com'
    ];

    for (const base of invidiousInstances) {
      try {
        const res = await axios.get(`${base}/api/v1/videos/${videoId}`, {
          headers: { 'User-Agent': 'SitriNelBot/1.0' },
          timeout: 10000
        });
        const durationSec = Number(res.data?.lengthSeconds || 0);
        if (mode === 'video' && durationSec > 180) {
          return { tooLong: true, durationSec };
        }
        if (mode === 'audio') {
          const adaptive = (res.data?.adaptiveFormats || [])
            .filter(f => f?.url && String(f.type || '').startsWith('audio/'))
            .sort((a, b) => (Number(b.bitrate) || 0) - (Number(a.bitrate) || 0));
          if (adaptive[0]?.url) {
            return {
              streamUrl: adaptive[0].url,
              mime: String(adaptive[0].type || 'audio/mp4').split(';')[0],
              kind: 'audio',
              durationSec
            };
          }
        } else {
          const formats = (res.data?.formatStreams || [])
            .filter(f => f?.url && String(f.type || '').startsWith('video/'));
          if (formats[0]?.url) {
            return {
              streamUrl: formats[0].url,
              mime: String(formats[0].type || 'video/mp4').split(';')[0],
              kind: 'video',
              durationSec
            };
          }
        }
      } catch {
        // Instance suivante
      }
    }
  }

  return null;
}

let lastYtdlpFailure = '';
let lastYtdlpDetails = '';

// Binaire autonome de yt-dlp (sans Python), téléchargé au besoin comme dans Erwin-Bot
const YTDLP_URL = 'https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp_linux';
const YTDLP_BIN = path.join(os.tmpdir(), 'sitri-nel-ytdlp', 'yt-dlp');
let ytdlpReadyPromise = null;

async function runBinary(file, args, options = {}) {
  const { execFile } = await import('child_process');
  const { promisify } = await import('util');
  return promisify(execFile)(file, args, { maxBuffer: 20 * 1024 * 1024, ...options });
}

function ensureYtdlpBinary() {
  if (ytdlpReadyPromise) return ytdlpReadyPromise;

  ytdlpReadyPromise = (async () => {
    try {
      await runBinary(YTDLP_BIN, ['--version'], { timeout: 20000 });
      return YTDLP_BIN;
    } catch {
      // absent ou inutilisable : on le télécharge
    }

    fs.mkdirSync(path.dirname(YTDLP_BIN), { recursive: true });
    logger.info('yt-dlp : téléchargement du binaire...');

    const res = await axios.get(YTDLP_URL, {
      responseType: 'arraybuffer',
      timeout: 120000,
      maxRedirects: 5
    });
    fs.writeFileSync(YTDLP_BIN, Buffer.from(res.data), { mode: 0o755 });
    fs.chmodSync(YTDLP_BIN, 0o755);

    const { stdout } = await runBinary(YTDLP_BIN, ['--version'], { timeout: 20000 });
    logger.info({ version: String(stdout).trim() }, 'yt-dlp : binaire prêt.');
    return YTDLP_BIN;
  })().catch(error => {
    ytdlpReadyPromise = null;
    throw error;
  });

  return ytdlpReadyPromise;
}

// Préparation en arrière-plan au démarrage
setTimeout(() => {
  ensureYtdlpBinary().catch(error =>
    logger.warn({ error: error?.message }, 'yt-dlp : préparation du binaire impossible.')
  );
}, 8000);

// Cookies YouTube : fichier cookies.txt en base64 (YOUTUBE_COOKIES_BASE64),
// ou texte collé tel quel (YOUTUBE_COOKIES) : format Netscape ou "nom=valeur; nom2=valeur2"
function buildYoutubeCookiesFile() {
  let raw = '';

  // 1. Fichier youtube_cookies.txt à la racine du projet (comme Erwin-Bot)
  try {
    const local = path.resolve('./youtube_cookies.txt');
    if (fs.existsSync(local) && fs.statSync(local).size > 50) raw = fs.readFileSync(local, 'utf8');
  } catch {
    raw = '';
  }

  // 2. Variable YOUTUBE_COOKIES_BASE64 (comme Erwin-Bot), ou YOUTUBE_COOKIES en texte brut
  if (!raw) {
    const b64 = cleanEnv(process.env.YOUTUBE_COOKIES_BASE64);
    raw = b64 ? Buffer.from(b64, 'base64').toString('utf8') : String(process.env.YOUTUBE_COOKIES || '').trim();
  }
  if (!raw) return '';

  if (!raw.includes('\n') && raw.includes('\\n')) raw = raw.replace(/\\n/g, '\n');

  if (raw.startsWith('# Netscape') || raw.startsWith('# HTTP') || raw.includes('\t')) {
    // « Export all » : on ne garde que les cookies YouTube / Google, les autres sites sont ignorés
    const keep = ['# Netscape HTTP Cookie File'];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;

      const httpOnly = trimmed.startsWith('#HttpOnly_');
      if (trimmed.startsWith('#') && !httpOnly) continue;

      const fields = (httpOnly ? trimmed.slice('#HttpOnly_'.length) : trimmed).split('\t');
      const domain = String(fields[0] || '').replace(/^\./, '').toLowerCase();
      if (/(^|\.)(youtube\.com|google\.com|googlevideo\.com|youtube-nocookie\.com)$/.test(domain)) {
        keep.push(trimmed);
      }
    }
    return keep.length > 1 ? `${keep.join('\n')}\n` : '';
  }

  const lines = ['# Netscape HTTP Cookie File'];
  for (const part of raw.split(';')) {
    const idx = part.indexOf('=');
    if (idx < 1) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (!name) continue;
    lines.push(`.youtube.com\tTRUE\t/\tTRUE\t2000000000\t${name}\t${value}`);
  }
  return lines.length > 1 ? `${lines.join('\n')}\n` : '';
}

// Téléchargement audio avec yt-dlp (mêmes réglages anti-blocage qu'Erwin-Bot)
async function downloadAudioWithYtdlp(videoUrl, { soundcloud = false } = {}) {
  lastYtdlpFailure = '';
  lastYtdlpDetails = '';

  let bin;
  try {
    bin = await ensureYtdlpBinary();
  } catch (error) {
    lastYtdlpFailure = `Binaire yt-dlp indisponible : ${String(error?.message || error).slice(0, 200)}`;
    return null;
  }

  const dir = path.join(os.tmpdir(), 'sitri-nel-play');
  fs.mkdirSync(dir, { recursive: true });

  const base = `play_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  let cookiesPath = null;

  try {
    const args = [
      videoUrl,
      '-o', path.join(dir, `${base}.%(ext)s`),
      '--no-playlist',
      '--no-warnings',
      '--force-ipv4',
      '--max-filesize', `${Math.floor(CONFIG.maxMediaBytes / (1024 * 1024))}M`
    ];

    let ffmpegPath = null;
    try {
      const ffmpegStatic = await import('ffmpeg-static');
      ffmpegPath = ffmpegStatic.default || null;
    } catch {
      // sans ffmpeg : pas de conversion
    }
    if (ffmpegPath) args.push('--ffmpeg-location', ffmpegPath);

    if (soundcloud) {
      // SoundCloud : on évite les extraits de 30 secondes et les pistes trop longues
      args.push(
        '-f', 'bestaudio[protocol^=http][ext=mp3]/bestaudio[ext=mp3]/bestaudio',
        '--socket-timeout', '15',
        '--retries', '2',
        '--match-filter', 'duration>60 & duration<900'
      );
    } else {
      // YouTube, sans cookies. Pas d'en-tête user-agent forcé : les liens des clients android/ios
      // sont liés à leur propre user-agent, et un autre provoque l'erreur 403.
      args.push(
        '-f', 'bestaudio[ext=m4a]/bestaudio/best',
        '--no-check-certificate',
        '--add-header', 'referer:https://www.youtube.com/'
      );
      if (ffmpegPath) args.push('-x', '--audio-format', 'm4a', '--audio-quality', '0');
    }

    // Cookies YouTube (méthode d'Erwin-Bot) : utilisés en premier s'ils existent
    const cookiesContent = soundcloud ? '' : buildYoutubeCookiesFile();
    if (cookiesContent) {
      cookiesPath = path.join(dir, `${base}_cookies.txt`);
      fs.writeFileSync(cookiesPath, cookiesContent);
    }

    // Plusieurs profils, du plus simple au plus large.
    // « anonymous » : sans cookies. Si YouTube répond « Sign in » à l'un d'eux, les autres échoueront aussi.
    const jsArgs = ['--js-runtimes', 'node'];
    const cookieArgs = cookiesPath ? ['--cookies', cookiesPath] : [];
    const clientProfiles = soundcloud
      ? [{ extra: [], anonymous: true }]
      : [
          ...(cookiesPath
            ? [
                {
                  extra: [...cookieArgs, '--extractor-args', 'youtube:player_client=android_vr,web_creator,ios,android'],
                  anonymous: false
                },
                { extra: [...jsArgs, ...cookieArgs], anonymous: false },
                {
                  extra: [...jsArgs, ...cookieArgs, '--extractor-args', 'youtube:player_client=tv,web_safari'],
                  anonymous: false
                }
              ]
            : []),
          { extra: ['--extractor-args', 'youtube:player_client=android_vr'], anonymous: true },
          {
            extra: ['--extractor-args', 'youtube:player_client=android_vr,web_creator,ios,android'],
            anonymous: true
          },
          { extra: [...jsArgs, '--extractor-args', 'youtube:player_client=tv,web_safari'], anonymous: true },
          { extra: [...jsArgs], anonymous: true }
        ];
    const ytdlpDeadline = Date.now() + 60000;

    let lastError = null;
    let succeeded = false;
    const profileErrors = [];
    let profileIndex = 0;

    for (const profile of clientProfiles) {
      profileIndex += 1;
      if (Date.now() > ytdlpDeadline) break;
      try {
        await runBinary(bin, [...args, ...profile.extra], { timeout: 45000 });
        succeeded = true;
        break;
      } catch (error) {
        lastError = error;

        const detail = String(error?.stderr || error?.message || '');
        const line =
          detail.split('\n').reverse().find(l => l.includes('ERROR')) ||
          detail.split('\n').filter(Boolean).pop() ||
          detail;
        profileErrors.push(
          `P${profileIndex}: ${error?.killed ? 'délai dépassé' : line.replace(/^ERROR:\s*/, '').slice(0, 110)}`
        );
        lastYtdlpDetails = profileErrors.join(' ; ');
        try {
          for (const f of fs.readdirSync(dir)) {
            if (f.startsWith(base) && !f.endsWith('_cookies.txt')) fs.unlinkSync(path.join(dir, f));
          }
        } catch {}

        // Adresse du serveur bloquée par YouTube : les autres profils sans cookies échoueront pareil
        if (profile.anonymous && /Sign in to confirm/i.test(detail)) break;
      }
    }

    if (!succeeded) throw lastError || new Error('yt-dlp a échoué.');

    const file = fs.readdirSync(dir).find(n => n.startsWith(base) && !n.endsWith('_cookies.txt'));
    if (!file) {
      lastYtdlpFailure = 'Aucun fichier audio produit (fichier trop gros ou format indisponible).';
      return null;
    }

    let ext = path.extname(file).slice(1).toLowerCase();
    let finalFile = file;
    const mimeByExt = {
      m4a: 'audio/mp4',
      mp4: 'audio/mp4',
      aac: 'audio/aac',
      mp3: 'audio/mpeg',
      ogg: 'audio/ogg; codecs=opus',
      opus: 'audio/ogg; codecs=opus'
    };
    if (!mimeByExt[ext] && ffmpegPath) {
      try {
        const converted = `${base}_conv.m4a`;
        await runBinary(
          ffmpegPath,
          ['-y', '-i', path.join(dir, file), '-vn', '-c:a', 'aac', '-b:a', '128k', path.join(dir, converted)],
          { timeout: 60000 }
        );
        finalFile = converted;
        ext = 'm4a';
      } catch (convError) {
        logger.warn({ error: convError?.message }, 'Conversion audio impossible.');
      }
    }

    const mimetype = mimeByExt[ext];
    if (!mimetype) {
      lastYtdlpFailure = `Format audio non compatible avec WhatsApp (.${ext}).`;
      return null;
    }

    const buffer = fs.readFileSync(path.join(dir, finalFile));
    if (!buffer.length || buffer.length > CONFIG.maxMediaBytes) {
      lastYtdlpFailure = 'Fichier audio vide ou trop gros.';
      return null;
    }

    return { buffer, mimetype };
  } catch (error) {
    const detail = String(error?.stderr || error?.message || '');
    const errLine =
      detail.split('\n').reverse().find(l => l.includes('ERROR')) || detail.split('\n').filter(Boolean).pop() || detail;
    lastYtdlpFailure = errLine.trim().slice(0, 300);
    logger.warn({ error: lastYtdlpFailure }, 'yt-dlp : téléchargement audio impossible.');
    return null;
  } finally {
    try {
      for (const f of fs.readdirSync(dir)) {
        if (f.startsWith(base)) fs.unlinkSync(path.join(dir, f));
      }
    } catch {}
  }
}

// ------------------------------------------------------------
// XPLAY / XSC / XTIKTOK / XINSTA : morceau EXACT, plusieurs sources
// ------------------------------------------------------------

const PLAY_MIN_COVERAGE = 0.5; // au moins la moitié des mots de la demande doivent se retrouver (titre + artiste)
const PLAY_UNWANTED_WORDS = [
  'cover', 'reprise', 'remix', 'live', 'concert', 'karaoke', 'instrumental', 'slowed', 'reverb',
  'sped up', 'speed up', 'nightcore', '8d', 'bass boosted', 'reaction', 'tutorial', 'lesson',
  'mashup', 'parody', 'parodie', 'ringtone', 'sonnerie', 'full album', 'album complet', 'playlist',
  'compilation', '1 hour', '10 hours', 'loop'
];

function parseClockDuration(text = '') {
  const parts = String(text).trim().split(':').map(Number);
  if (!parts.length || parts.some(n => Number.isNaN(n))) return 0;
  return parts.reduce((total, n) => total * 60 + n, 0);
}

function decodeJsonText(value = '') {
  try {
    return JSON.parse(`"${value}"`);
  } catch {
    return String(value).replace(/\\u0026/g, '&').replace(/\\"/g, '"');
  }
}

// Note un résultat par rapport à la demande : bonne correspondance, version originale, durée plausible
function scorePlayCandidate(query, candidate) {
  const queryTokens = significantTokens(query);
  const hayText = `${candidate.title || ''} ${candidate.channel || ''}`;
  const hayTokens = new Set(significantTokens(hayText));
  const covered = queryTokens.filter(token => hayTokens.has(token)).length;
  const coverage = queryTokens.length ? covered / queryTokens.length : 0;

  const queryNorm = ` ${normalizeLoose(query)} `;
  const titleNorm = ` ${normalizeLoose(candidate.title || '')} `;
  const channelNorm = normalizeLoose(candidate.channel || '');
  const hayNorm = normalizeLoose(hayText);

  let score = coverage * 100;
  if (queryNorm.trim() && hayNorm.includes(queryNorm.trim())) score += 20;

  // Reprises, remix, live... écartés sauf si la personne les demande
  for (const word of PLAY_UNWANTED_WORDS) {
    const w = ` ${normalizeLoose(word)} `;
    if (titleNorm.includes(w) && !queryNorm.includes(w)) score -= 45;
  }

  if (/official audio|audio officiel/.test(titleNorm)) score += 8;
  if (/ topic$/.test(channelNorm)) score += 10;
  if (/vevo/.test(channelNorm)) score += 5;
  if (/official|officiel/.test(titleNorm)) score += 3;

  const duration = Number(candidate.duration || 0);
  if (duration) {
    if (duration < 60) score -= 30;
    else if (duration > 720) score -= 40;
    else if (duration >= 90 && duration <= 540) score += 4;
  }

  return { score, coverage };
}

function rankPlayCandidates(query, list) {
  const seen = new Set();
  return (list || [])
    .filter(item => item?.url && !seen.has(item.url) && seen.add(item.url))
    .map((item, index) => {
      const { score, coverage } = scorePlayCandidate(query, item);
      return { ...item, coverage, score: score - index * 0.5 }; // à score égal, l'ordre de la plateforme est gardé
    })
    .sort((a, b) => b.score - a.score);
}

function firstUrlIn(text = '') {
  return (String(text).match(/https?:\/\/[^\s<>"']+/i) || [''])[0];
}

function hostOfUrl(url = '') {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

async function searchYouTubeWithMeta(query) {
  const clean = String(query || '').trim();
  if (!clean) return [];

  try {
    const res = await axios.get('https://www.youtube.com/results', {
      params: { search_query: clean },
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
        'Accept-Language': 'fr-FR,fr;q=0.9,en;q=0.8'
      },
      timeout: 8000
    });
    const html = String(res.data || '');
    const items = [];

    for (const chunk of html.split('"videoRenderer":{"videoId":"').slice(1)) {
      const id = chunk.slice(0, 11);
      if (!/^[A-Za-z0-9_-]{11}$/.test(id)) continue;

      const title = (chunk.match(/"title":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1];
      if (!title) continue;

      const channel = (chunk.match(/"ownerText":\{"runs":\[\{"text":"((?:[^"\\]|\\.)*)"/) || [])[1] || '';
      const length = (chunk.match(/"lengthText":\{[\s\S]{0,300}?"simpleText":"([\d:]+)"/) || [])[1] || '';

      items.push({
        title: decodeJsonText(title),
        channel: decodeJsonText(channel),
        duration: parseClockDuration(length),
        url: `https://www.youtube.com/watch?v=${id}`,
        source: 'youtube'
      });
      if (items.length >= 10) break;
    }

    return items;
  } catch {
    return [];
  }
}

// Recherche via yt-dlp lui-même (ytsearch / scsearch) : titres, artistes et durées fiables
async function searchWithYtdlp(prefix, query, source) {
  try {
    const bin = await ensureYtdlpBinary();
    const { stdout } = await runBinary(
      bin,
      [`${prefix}8:${query}`, '--flat-playlist', '-J', '--no-warnings', '--force-ipv4', '--socket-timeout', '15'],
      { timeout: 30000 }
    );
    const data = JSON.parse(String(stdout));

    return (data.entries || [])
      .filter(Boolean)
      .map(entry => ({
        title: String(entry.title || ''),
        channel: String(entry.channel || entry.uploader || ''),
        duration: Number(entry.duration || 0),
        url:
          entry.webpage_url ||
          (source === 'youtube' && entry.id ? `https://www.youtube.com/watch?v=${entry.id}` : entry.url) ||
          '',
        source
      }))
      .filter(entry => entry.title && /^https?:\/\//i.test(entry.url));
  } catch {
    return [];
  }
}

async function searchPlayCandidates(query) {
  let list = await searchYouTubeWithMeta(query);
  if (list.length < 3) list = list.concat(await searchWithYtdlp('ytsearch', query, 'youtube'));
  if (!list.length) {
    list = (await searchYouTubeCandidates(query)).map(item => ({ ...item, channel: '', duration: 0, source: 'youtube' }));
  }
  return rankPlayCandidates(query, list);
}

async function searchSoundcloudCandidates(query) {
  return rankPlayCandidates(query, await searchWithYtdlp('scsearch', query, 'soundcloud'));
}

function playTitleLine(candidate) {
  return `${candidate.title}${candidate.channel ? ` — ${candidate.channel}` : ''}`;
}

// Téléchargement d'une vidéo (TikTok, Instagram) avec yt-dlp, au format mp4 lisible par WhatsApp
async function downloadVideoWithYtdlp(videoUrl) {
  lastYtdlpFailure = '';

  let bin;
  try {
    bin = await ensureYtdlpBinary();
  } catch (error) {
    lastYtdlpFailure = `Binaire yt-dlp indisponible : ${String(error?.message || error).slice(0, 200)}`;
    return null;
  }

  const dir = path.join(os.tmpdir(), 'sitri-nel-video');
  fs.mkdirSync(dir, { recursive: true });
  const base = `vid_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  try {
    const args = [
      videoUrl,
      '-o', path.join(dir, `${base}.%(ext)s`),
      '--no-playlist',
      '--no-warnings',
      '--force-ipv4',
      '--socket-timeout', '20',
      '--retries', '2',
      '--max-filesize', `${Math.floor(CONFIG.maxMediaBytes / (1024 * 1024))}M`,
      '-f', 'b[ext=mp4][vcodec^=avc1]/b[ext=mp4]/bv*[ext=mp4]+ba[ext=m4a]/bv*+ba/b',
      '--merge-output-format', 'mp4'
    ];

    let ffmpegPath = null;
    try {
      const ffmpegStatic = await import('ffmpeg-static');
      ffmpegPath = ffmpegStatic.default || null;
    } catch {}
    if (ffmpegPath) args.push('--ffmpeg-location', ffmpegPath);

    await runBinary(bin, args, { timeout: 90000 });

    const file = fs.readdirSync(dir).find(name => name.startsWith(base));
    if (!file) {
      lastYtdlpFailure = 'Aucune vidéo produite (trop lourde ou indisponible).';
      return null;
    }

    let finalFile = file;
    if (!/\.mp4$/i.test(file) && ffmpegPath) {
      const converted = `${base}_conv.mp4`;
      await runBinary(
        ffmpegPath,
        ['-y', '-i', path.join(dir, file), '-c:v', 'libx264', '-c:a', 'aac', '-movflags', '+faststart', path.join(dir, converted)],
        { timeout: 90000 }
      );
      finalFile = converted;
    }

    const buffer = fs.readFileSync(path.join(dir, finalFile));
    if (!buffer.length || buffer.length > CONFIG.maxMediaBytes) {
      lastYtdlpFailure = 'Vidéo vide ou trop lourde pour WhatsApp.';
      return null;
    }

    return { buffer, mimetype: 'video/mp4' };
  } catch (error) {
    const detail = String(error?.stderr || error?.message || '');
    const line =
      detail.split('\n').reverse().find(l => l.includes('ERROR')) || detail.split('\n').filter(Boolean).pop() || detail;
    lastYtdlpFailure = line.replace(/^ERROR:\s*/, '').trim().slice(0, 300);
    logger.warn({ error: lastYtdlpFailure }, 'yt-dlp : téléchargement vidéo impossible.');
    return null;
  } finally {
    try {
      for (const f of fs.readdirSync(dir)) {
        if (f.startsWith(base)) fs.unlinkSync(path.join(dir, f));
      }
    } catch {}
  }
}

// Xsc : SoundCloud (recherche par titre, ou lien soundcloud.com)
async function handleSoundcloudCommand(jid, message, args) {
  const input = String(args || '').trim() || getQuotedText(message);
  if (!input) {
    await sendReply(jid, '🎧 Utilisation : Xsc titre ou artiste  (ou un lien soundcloud.com)', message);
    return;
  }

  await sendReply(jid, `🎧 Recherche SoundCloud : "${input.slice(0, 120)}"...`, message);

  let target = null;
  const directUrl = firstUrlIn(input);

  if (directUrl) {
    if (!/(^|\.)soundcloud\.com$/i.test(hostOfUrl(directUrl))) {
      await sendReply(jid, '⚠️ Xsc accepte seulement les liens soundcloud.com (ou un titre à rechercher).', message);
      return;
    }
    target = { url: directUrl, title: 'SoundCloud', channel: '' };
  } else {
    const found = await searchSoundcloudCandidates(input);
    target = found.find(c => c.coverage >= PLAY_MIN_COVERAGE) || null;

    if (!target) {
      const closest = found.slice(0, 3);
      await sendReply(
        jid,
        closest.length
          ? `🔎 Je n'ai pas trouvé exactement « ${input} » sur SoundCloud.\n\nLes plus proches :\n${closest
              .map((c, i) => `${i + 1}. ${playTitleLine(c)}\n   ${c.url}`)
              .join('\n')}\n\nPrécise l'artiste : Xsc artiste - titre`
          : `⚠️ Rien trouvé pour « ${input} » sur SoundCloud.`,
        message
      );
      return;
    }
  }

  const audio = await downloadAudioWithYtdlp(target.url, { soundcloud: true });
  if (!audio) {
    await sendReply(
      jid,
      `⚠️ Impossible de récupérer ce son pour le moment.\n🔗 ${target.url}` +
        (cleanEnv(process.env.XPLAY_DEBUG) === '1' && isOwnerMessage(message) ? `\n\n🛠️ ${lastYtdlpFailure}` : ''),
      message
    );
    return;
  }

  await sock.sendMessage(jid, { audio: audio.buffer, mimetype: audio.mimetype, ptt: false }, { quoted: message });
  await sendReply(jid, `🎶 ${playTitleLine(target)}\n(source : SoundCloud)\n\n${SIGNATURE}`, message);
}

// Xtiktok / Xinsta : vidéo à partir d'un lien (ou en répondant à un message qui contient le lien)
async function handleSocialVideoCommand(jid, message, command, args) {
  const isTikTok = command === 'tiktok';
  const platformName = isTikTok ? 'TikTok' : 'Instagram';
  const hostOk = isTikTok ? /(^|\.)tiktok\.com$/i : /(^|\.)instagram\.com$/i;

  const url = firstUrlIn(args) || firstUrlIn(getQuotedText(message));
  if (!url) {
    await sendReply(jid, `🎬 Utilisation : X${command} lien ${platformName}  (ou réponds à un message qui contient le lien)`, message);
    return;
  }

  if (!hostOk.test(hostOfUrl(url))) {
    await sendReply(jid, `⚠️ Ce lien n'est pas un lien ${platformName}.`, message);
    return;
  }

  await sendReply(jid, `⏳ Téléchargement ${platformName} en cours...`, message);

  const video = await downloadVideoWithYtdlp(url);
  if (!video) {
    await sendReply(
      jid,
      `⚠️ Impossible de télécharger cette vidéo ${platformName}.\n` +
        (isTikTok
          ? 'Vérifie que le lien est public (pas un diaporama photo).'
          : "Instagram bloque souvent les serveurs : vérifie que la publication est publique, ou réessaie plus tard.") +
        (cleanEnv(process.env.XPLAY_DEBUG) === '1' && isOwnerMessage(message) ? `\n\n🛠️ ${lastYtdlpFailure}` : ''),
      message
    );
    return;
  }

  await sock.sendMessage(
    jid,
    { video: video.buffer, mimetype: video.mimetype, caption: `🎬 ${platformName}\n\n${SIGNATURE}` },
    { quoted: message }
  );
}

async function handlePlayOrVideoCommand(jid, message, command, args) {
  const query = String(args || '').trim();
  const isAudio = command === 'play';

  if (!query) {
    await sendReply(
      jid,
      isAudio
        ? '🎵 Utilisation : Xplay titre de la chanson ou artiste'
        : '🎬 Utilisation : Xvideo titre de la vidéo ou sujet (max 3 min)',
      message
    );
    return true;
  }

  await sendReply(
    jid,
    isAudio
      ? `🎵 Recherche audio en cours pour : "${query}"...`
      : `🎬 Recherche vidéo en cours pour : "${query}" (max 3 min)...`,
    message
  );

  // Résultats classés par ressemblance avec la demande (titre + artiste), versions originales d'abord
  const results = await searchPlayCandidates(query);
  const matching = results.filter(c => c.coverage >= PLAY_MIN_COVERAGE);
  const top = matching[0] || null;

  if (isAudio) {
    const playStartedAt = Date.now();
    const ytDetails = [];

    // 1) YouTube : seulement les résultats qui correspondent vraiment à la demande
    for (const candidate of matching.slice(0, 3)) {
      if (!candidate?.url) continue;
      // On n'essaie une autre vidéo que si l'échec précédent a été rapide
      if (Date.now() - playStartedAt > 25000) break;

      const audio = await downloadAudioWithYtdlp(candidate.url);
      if (audio) {
        await sock.sendMessage(
          jid,
          { audio: audio.buffer, mimetype: audio.mimetype, ptt: false },
          { quoted: message }
        );
        await sendReply(jid, `🎶 ${playTitleLine(candidate)}\n\n${SIGNATURE}`, message);
        return true;
      }

      if (lastYtdlpDetails) ytDetails.push(lastYtdlpDetails);

      // Si YouTube bloque tout le serveur ou que yt-dlp est absent, inutile d'insister
      if (/Sign in|bot|reloaded|Binaire yt-dlp indisponible/i.test(lastYtdlpFailure)) break;
    }

    // 2) SoundCloud : on cherche le même morceau (même contrôle de correspondance)
    const youtubeFailure = ytDetails.join(' || ') || lastYtdlpFailure;
    const debugOwner = cleanEnv(process.env.XPLAY_DEBUG) === '1' && isOwnerMessage(message);
    const scMatching = (await searchSoundcloudCandidates(query)).filter(c => c.coverage >= PLAY_MIN_COVERAGE);

    for (const candidate of scMatching.slice(0, 2)) {
      const sc = await downloadAudioWithYtdlp(candidate.url, { soundcloud: true });
      if (!sc) continue;

      if (debugOwner) {
        await sendReply(
          jid,
          `🛠️ YouTube a échoué : ${youtubeFailure}${/Sign in/i.test(youtubeFailure) ? '\n\n🍪 YouTube bloque l’adresse du serveur : il faut des cookies (variable YOUTUBE_COOKIES_BASE64 ou fichier youtube_cookies.txt), comme Erwin-Bot.' : ''}`.slice(0, 900),
          message
        );
      }
      await sock.sendMessage(
        jid,
        { audio: sc.buffer, mimetype: sc.mimetype, ptt: false },
        { quoted: message }
      );
      await sendReply(jid, `🎶 ${playTitleLine(candidate)}\n(source : SoundCloud)\n\n${SIGNATURE}`, message);
      return true;
    }
    lastYtdlpFailure = `YouTube : ${youtubeFailure} | SoundCloud : ${lastYtdlpFailure}`.slice(0, 700);
  }

  if (!top) {
    // Rien ne correspond vraiment : on n'envoie jamais un autre morceau, on propose les plus proches
    const closest = results.slice(0, 3);
    await sendReply(
      jid,
      closest.length
        ? `🔎 Je n'ai pas trouvé exactement « ${query} ».\n\nLes plus proches :\n${closest
            .map((c, i) => `${i + 1}. ${playTitleLine(c)}\n   ${c.url}`)
            .join('\n')}\n\nPrécise l'artiste : Xplay artiste - titre`
        : `⚠️ Aucun résultat trouvé pour "${query}". Réessaie avec un titre plus précis.`,
      message
    );
    return true;
  }

  const resolved = await resolveStreamUrl(top.url, isAudio ? 'audio' : 'video');

  if (resolved?.tooLong) {
    await sendReply(
      jid,
      `⏱️ 𝗩𝗜𝗗𝗘́𝗢 𝗧𝗥𝗢𝗣 𝗟𝗢𝗡𝗚𝗨𝗘 (${formatDuration(resolved.durationSec)})\n` +
        `La limite pour l'envoi direct est fixée à 3 minutes (180 s).\n` +
        `🔗 Lien : ${top.url}\n\n${SIGNATURE}`,
      message
    );
    return true;
  }

  if (resolved?.streamUrl) {
    try {
      const dl = await axios.get(resolved.streamUrl, {
        responseType: 'arraybuffer',
        timeout: 30000,
        maxContentLength: CONFIG.maxMediaBytes,
        maxBodyLength: CONFIG.maxMediaBytes,
        headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) SitriNelBot/1.0' }
      });

      const buf = Buffer.from(dl.data);
      const headerMime = String(dl.headers['content-type'] || '').toLowerCase().split(';')[0].trim();
      const mime = headerMime || resolved.mime || (isAudio ? 'audio/mpeg' : 'video/mp4');

      if (buf.length > 0 && buf.length <= CONFIG.maxMediaBytes) {
        if (isAudio) {
          await sock.sendMessage(
            jid,
            {
              audio: buf,
              mimetype: mime.startsWith('audio/') ? mime : 'audio/mp4',
              ptt: false
            },
            { quoted: message }
          );
          return true;
        }

        await sock.sendMessage(
          jid,
          {
            video: buf,
            mimetype: mime.startsWith('video/') ? mime : 'video/mp4'
          },
          { quoted: message }
        );
        return true;
      }
    } catch (dlErr) {
      logger.warn({ error: dlErr?.message }, 'Téléchargement direct du flux impossible, repli sur le lien.');
    }
  }

  await sendReply(
    jid,
    `${isAudio ? '🎵 𝗔𝗨𝗗𝗜𝗢 𝗧𝗥𝗢𝗨𝗩𝗘́' : '🎬 𝗩𝗜𝗗𝗘́𝗢 𝗧𝗥𝗢𝗨𝗩𝗘́𝗘'}\n\n` +
      `📌 Titre : ${top.title}\n` +
      `🔗 Lien : ${top.url}\n\n` +
      `Le téléchargement direct du fichier n’a pas abouti côté serveur, utilise le lien ci-dessus.` +
      (isAudio && lastYtdlpFailure && cleanEnv(process.env.XPLAY_DEBUG) === '1' && isOwnerMessage(message)
        ? `\n\n🛠️ Diagnostic : ${lastYtdlpFailure}`
        : '') +
      `\n\n${SIGNATURE}`,
    message
  );
  return true;
}

async function multimediaNotIntegrated(jid, message, command) {
  return handlePlayOrVideoCommand(jid, message, command, '');
}

// ------------------------------------------------------------
// 24. ROUTEUR : ANALYSE DES COMMANDES
// ------------------------------------------------------------

function parseCommand(text = '') {
  const match = String(text).trim().match(/^x(\p{L}+)(?:[\s-]+([\s\S]*))?$/iu);

  // « lens » écrit sans X : accepté (le traitement ignore le message s'il n'y a aucune image)
  if (!match) {
    const bare = String(text).trim().match(/^lens(?:[\s-]+([\s\S]*))?$/i);
    return bare ? { command: 'lens', args: (bare[1] || '').trim(), bare: true } : null;
  }

  return {
    // Les accents sont ignorés : « Xrésumé », « Xrésume » et « Xresume » sont la même commande
    command: match[1].normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(),
    args: (match[2] || '').trim()
  };
}

function getDisplayName(message, sender) {
  return message?.pushName || getNumber(sender) || 'Utilisateur';
}

function getResultText(result, fallback) {
  if (typeof result === 'string') return result;

  if (result && typeof result === 'object') {
    return result.message || result.text || result.reply || fallback;
  }

  return fallback;
}

function getUptimeText() {
  const seconds = Math.floor((Date.now() - PROCESS_STARTED_AT) / 1000);
  const memory = process.memoryUsage();

  return `
╭━━〔 🧬 𝗦𝗜𝗧𝗥𝗜-𝗡𝗘𝗟 〕━━╮

◈ 𝗦𝗬𝗦𝗧𝗘̀𝗠𝗘
├ État : ${connectionStatus}
├ Fonctionnement : ${formatDuration(seconds)}
├ Node.js : ${process.version}
├ Plateforme : ${process.platform}
└ Mémoire : ${(memory.rss / 1024 / 1024).toFixed(1)} MB

◈ 𝗖𝗢𝗡𝗡𝗘𝗫𝗜𝗢𝗡
├ WhatsApp : ${sock ? 'Initialisé' : 'Indisponible'}
├ Base de données : ${USE_TURSO ? 'Turso' : 'SQLite local'}
└ IA : ${CONFIG.groqKey ? `Groq (${CONFIG.groqModel})` : 'Non configurée'}

${SIGNATURE}
`.trim();
}

// ------------------------------------------------------------
// 25. ROUTEUR : GROUPES DE COMMANDES
// ------------------------------------------------------------

async function handleEconomyCommand(jid, message, sender, command) {
  if (command === 'daily') {
    const result = await dailyReward(sender);
    await sendReply(jid, getResultText(result, '🎁 Récompense quotidienne indisponible.'), message);
    return true;
  }

  if (command === 'coins') {
    const user = await getUser(sender);
    await sendReply(jid, `💠 𝗫𝗖𝗢𝗜𝗡𝗦\n\nSolde : ${Number(user?.coins || 0)} XCoins\n\n${SIGNATURE}`, message);
    return true;
  }

  if (command === 'p' || command === 'xp' || command === 'rank' || command === 'profil') {
    await sendVisualStatCard(jid, message, sender, command === 'p' ? 'xp' : command);
    return true;
  }

  return false;
}

async function handleQuizCommand(jid, message, sender, command, args) {
  if (command === 'quiz') {
    const result = await startQuiz(jid, args);
    await sendReply(jid, getResultText(result, '🧠 Réponds avec Xreponse suivi de ta réponse.'), message);
    return true;
  }

  if (command === 'reponse') {
    if (!args) {
      await sendReply(jid, 'Utilisation : Xreponse suivi de ta réponse.', message);
      return true;
    }

    const result = await answerQuiz(jid, sender, args);
    await sendReply(jid, getResultText(result, 'La réponse a été traitée.'), message);
    return true;
  }

  return false;
}

function explainAIFailure(error) {
  let status = error?.response?.status;

  const apiError = error?.response?.data?.error;
  const apiMessage = String(
    (typeof apiError === 'string' ? apiError : apiError?.message) || ''
  );

  if (/api key/i.test(apiMessage)) status = 401;

  const provider = error?.provider || 'IA';

  const reasons = {
    401: `La clé ${provider} est refusée. Vérifie-la dans Railway.`,
    402: `Solde ${provider} épuisé. Recharge ou attends le renouvellement gratuit.`,
    403: `Accès ${provider} refusé (clé, autorisation ou région).`,
    429: `Limite ${provider} atteinte. Réessaie dans un instant.`,
    400: `${provider} a refusé la requête : ${apiMessage || 'modèle ou message non valide'}.`,
    404: `Le modèle ${provider} demandé est introuvable.`,
    500: `${provider} rencontre un problème temporaire. Réessaie dans un instant.`,
    503: `${provider} est surchargé. Réessaie dans un instant.`
  };

  return (
    error?.userMessage ||
    reasons[status] ||
    `Le service ${provider} ne répond pas pour le moment. Réessaie plus tard.`
  );
}

// ------------------------------------------------------------
// HORLOGE INTERNATIONALE, DATE ET MÉTÉO
// ------------------------------------------------------------

const CLOCK_DEFAULT = { label: 'au Bénin', tz: 'Africa/Porto-Novo', geo: 'Cotonou' };

const CLOCK_PLACES = [
  { names: ['benin', 'cotonou', 'porto novo', 'porto-novo', 'parakou'], label: 'au Bénin', tz: 'Africa/Porto-Novo', geo: 'Cotonou' },
  { names: ['france', 'paris'], label: 'en France', tz: 'Europe/Paris', geo: 'Paris' },
  { names: ['cote d\'ivoire', 'abidjan', 'yamoussoukro'], label: 'en Côte d’Ivoire', tz: 'Africa/Abidjan', geo: 'Abidjan' },
  { names: ['cameroun', 'douala', 'yaounde'], label: 'au Cameroun', tz: 'Africa/Douala', geo: 'Douala' },
  { names: ['senegal', 'dakar'], label: 'au Sénégal', tz: 'Africa/Dakar', geo: 'Dakar' },
  { names: ['nigeria', 'lagos', 'abuja'], label: 'au Nigeria', tz: 'Africa/Lagos', geo: 'Lagos' },
  { names: ['togo', 'lome'], label: 'au Togo', tz: 'Africa/Lome', geo: 'Lomé' },
  { names: ['ghana', 'accra'], label: 'au Ghana', tz: 'Africa/Accra', geo: 'Accra' },
  { names: ['mali', 'bamako'], label: 'au Mali', tz: 'Africa/Bamako', geo: 'Bamako' },
  { names: ['burkina', 'burkina faso', 'ouagadougou'], label: 'au Burkina Faso', tz: 'Africa/Ouagadougou', geo: 'Ouagadougou' },
  { names: ['niger', 'niamey'], label: 'au Niger', tz: 'Africa/Niamey', geo: 'Niamey' },
  { names: ['guinee', 'conakry'], label: 'en Guinée', tz: 'Africa/Conakry', geo: 'Conakry' },
  { names: ['gabon', 'libreville'], label: 'au Gabon', tz: 'Africa/Libreville', geo: 'Libreville' },
  { names: ['congo', 'brazzaville'], label: 'au Congo', tz: 'Africa/Brazzaville', geo: 'Brazzaville' },
  { names: ['rdc', 'kinshasa', 'republique democratique du congo'], label: 'en RDC', tz: 'Africa/Kinshasa', geo: 'Kinshasa' },
  { names: ['maroc', 'casablanca', 'rabat'], label: 'au Maroc', tz: 'Africa/Casablanca', geo: 'Casablanca' },
  { names: ['algerie', 'alger'], label: 'en Algérie', tz: 'Africa/Algiers', geo: 'Alger' },
  { names: ['tunisie', 'tunis'], label: 'en Tunisie', tz: 'Africa/Tunis', geo: 'Tunis' },
  { names: ['egypte', 'le caire', 'caire'], label: 'en Égypte', tz: 'Africa/Cairo', geo: 'Le Caire' },
  { names: ['madagascar', 'antananarivo'], label: 'à Madagascar', tz: 'Indian/Antananarivo', geo: 'Antananarivo' },
  { names: ['afrique du sud', 'johannesburg', 'le cap'], label: 'en Afrique du Sud', tz: 'Africa/Johannesburg', geo: 'Johannesburg' },
  { names: ['belgique', 'bruxelles'], label: 'en Belgique', tz: 'Europe/Brussels', geo: 'Bruxelles' },
  { names: ['suisse', 'geneve', 'zurich'], label: 'en Suisse', tz: 'Europe/Zurich', geo: 'Zurich' },
  { names: ['allemagne', 'berlin'], label: 'en Allemagne', tz: 'Europe/Berlin', geo: 'Berlin' },
  { names: ['espagne', 'madrid'], label: 'en Espagne', tz: 'Europe/Madrid', geo: 'Madrid' },
  { names: ['italie', 'rome'], label: 'en Italie', tz: 'Europe/Rome', geo: 'Rome' },
  { names: ['royaume-uni', 'royaume uni', 'angleterre', 'londres', 'uk'], label: 'au Royaume-Uni', tz: 'Europe/London', geo: 'Londres' },
  { names: ['russie', 'moscou'], label: 'en Russie', tz: 'Europe/Moscow', geo: 'Moscou' },
  { names: ['turquie', 'istanbul'], label: 'en Turquie', tz: 'Europe/Istanbul', geo: 'Istanbul' },
  { names: ['canada', 'montreal', 'toronto'], label: 'au Canada', tz: 'America/Toronto', geo: 'Toronto' },
  { names: ['etats-unis', 'etats unis', 'usa', 'new york', 'amerique'], label: 'aux États-Unis (New York)', tz: 'America/New_York', geo: 'New York' },
  { names: ['bresil', 'sao paulo'], label: 'au Brésil', tz: 'America/Sao_Paulo', geo: 'São Paulo' },
  { names: ['japon', 'tokyo'], label: 'au Japon', tz: 'Asia/Tokyo', geo: 'Tokyo' },
  { names: ['chine', 'pekin', 'shanghai'], label: 'en Chine', tz: 'Asia/Shanghai', geo: 'Shanghai' },
  { names: ['coree', 'coree du sud', 'seoul'], label: 'en Corée du Sud', tz: 'Asia/Seoul', geo: 'Séoul' },
  { names: ['inde', 'new delhi', 'delhi', 'mumbai'], label: 'en Inde', tz: 'Asia/Kolkata', geo: 'New Delhi' },
  { names: ['dubai', 'emirats', 'emirats arabes unis'], label: 'à Dubaï', tz: 'Asia/Dubai', geo: 'Dubaï' },
  { names: ['australie', 'sydney'], label: 'en Australie', tz: 'Australia/Sydney', geo: 'Sydney' }
];

function normalizeClockText(value = '') {
  return String(value)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

const CLOCK_WEATHER_RE = /(quel temps|meteo|temperature|fait[- ]il (chaud|froid|beau)|il fait (chaud|froid|beau))/;
const CLOCK_TIME_RE =
  /(quelle heure|l'heure (qu'il|actuelle|exacte|maintenant|est)|heure actuelle|quel jour (sommes|est[- ]on|on est|nous sommes)|on est quel jour|on est le combien|quelle est la date|la date (d'aujourd|actuelle|du jour)|quelle date)/;

function extractClockPlace(n) {
  const cleaned = n
    .replace(/[?!.,;]+/g, ' ')
    .replace(/\b(actuellement|maintenant|en ce moment|aujourd'hui|stp|svp|s'il te plait|la bas|exactement)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const matches = [
    ...cleaned.matchAll(/\b(?:au|aux|en|a|dans|de|du|pour|chez)\s+(?:la |le |les |l')?([a-z' -]{2,40})/g)
  ];
  if (!matches.length) return '';

  const last = matches[matches.length - 1][1].trim();
  return last.split(/\s+(?:et|ou|puis)\s+/)[0].trim();
}

async function geocodeClockPlace(name) {
  try {
    const res = await axios.get('https://geocoding-api.open-meteo.com/v1/search', {
      params: { name, count: 1, language: 'fr', format: 'json' },
      timeout: 8000
    });
    const r = res.data?.results?.[0];
    if (!r) return null;
    return {
      label: `à ${r.name}${r.country ? ` (${r.country})` : ''}`,
      tz: r.timezone,
      geo: r.name,
      lat: r.latitude,
      lon: r.longitude
    };
  } catch (error) {
    logger.warn({ error: error?.message }, 'Horloge : lieu introuvable.');
    return null;
  }
}

async function resolveClockPlace(rawName) {
  if (!rawName) return { ...CLOCK_DEFAULT, isDefault: true };

  const n = normalizeClockText(rawName).replace(/^(la |le |les |l')/, '');
  const hit = CLOCK_PLACES.find(place => place.names.includes(n));
  if (hit) return hit;

  const found = await geocodeClockPlace(rawName);
  return found?.tz ? found : null;
}

function formatClockAnswer(place) {
  const now = new Date();
  const fmt = options => new Intl.DateTimeFormat('fr-FR', { timeZone: place.tz, ...options });

  const time = fmt({ hour: '2-digit', minute: '2-digit', hour12: false }).format(now);
  const date = fmt({ weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(now);
  const offset =
    fmt({ timeZoneName: 'shortOffset' }).formatToParts(now).find(part => part.type === 'timeZoneName')?.value || '';

  const lines = [
    `🕐 Il est *${time}* ${place.label}`,
    `📅 ${date.charAt(0).toUpperCase()}${date.slice(1)}`,
    `🌍 Fuseau : ${place.tz.replace(/_/g, ' ')}${offset ? ` (${offset})` : ''}`
  ];
  if (place.isDefault) lines.push('', 'Demande-moi une autre ville ou un autre pays si tu veux son heure.');
  return lines.join('\n');
}

const WEATHER_CODES = {
  0: ['☀️', 'Ciel dégagé'],
  1: ['🌤️', 'Plutôt dégagé'],
  2: ['⛅', 'Partiellement nuageux'],
  3: ['☁️', 'Couvert'],
  45: ['🌫️', 'Brouillard'],
  48: ['🌫️', 'Brouillard givrant'],
  51: ['🌦️', 'Bruine légère'],
  53: ['🌦️', 'Bruine'],
  55: ['🌦️', 'Bruine forte'],
  61: ['🌧️', 'Pluie légère'],
  63: ['🌧️', 'Pluie'],
  65: ['🌧️', 'Forte pluie'],
  71: ['🌨️', 'Neige légère'],
  73: ['🌨️', 'Neige'],
  75: ['🌨️', 'Forte neige'],
  80: ['🌦️', 'Averses légères'],
  81: ['🌧️', 'Averses'],
  82: ['⛈️', 'Fortes averses'],
  95: ['⛈️', 'Orage'],
  96: ['⛈️', 'Orage avec grêle'],
  99: ['⛈️', 'Orage violent avec grêle']
};

async function buildWeatherAnswer(place) {
  let lat = place.lat;
  let lon = place.lon;

  if (lat === undefined || lon === undefined) {
    const geo = await geocodeClockPlace(place.geo || place.label);
    if (!geo) throw new Error('Lieu introuvable pour la météo.');
    lat = geo.lat;
    lon = geo.lon;
  }

  const res = await axios.get('https://api.open-meteo.com/v1/forecast', {
    params: {
      latitude: lat,
      longitude: lon,
      current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m',
      timezone: 'auto'
    },
    timeout: 10000
  });

  const c = res.data?.current;
  if (!c) throw new Error('Météo indisponible.');

  const [icon, text] = WEATHER_CODES[c.weather_code] || ['🌡️', 'Conditions variables'];
  return [
    `${icon} Météo ${place.label}`,
    `🌡️ ${Math.round(c.temperature_2m)} °C (ressenti ${Math.round(c.apparent_temperature)} °C)`,
    `☁️ ${text}`,
    `💧 Humidité : ${Math.round(c.relative_humidity_2m)} %`,
    `💨 Vent : ${Math.round(c.wind_speed_10m)} km/h`
  ].join('\n');
}

// Renvoie un texte si le message demande l'heure, la date ou la météo, sinon null
async function tryAnswerClockOrWeather(text) {
  const n = normalizeClockText(text);
  if (!n || n.split(' ').length > 16) return null;

  const wantsWeather = CLOCK_WEATHER_RE.test(n);
  const wantsTime = !wantsWeather && CLOCK_TIME_RE.test(n);
  if (!wantsWeather && !wantsTime) return null;

  const place = await resolveClockPlace(extractClockPlace(n));
  if (!place) return '🌍 Je ne trouve pas ce lieu. Essaie avec le nom d’un pays ou d’une grande ville.';

  if (wantsTime) return formatClockAnswer(place);

  try {
    return await buildWeatherAnswer(place);
  } catch (error) {
    logger.warn({ error: error?.message }, 'Météo indisponible.');
    return '⚠️ Je n’arrive pas à récupérer la météo pour le moment.';
  }
}

// ------------------------------------------------------------
// XRESUME (résumé du groupe) ET XSOURCE (d'où vient cette image ?)
// ------------------------------------------------------------

const groupChatBuffer = new Map();
const insightCooldowns = new Map();
const INSIGHT_COOLDOWN_MS = 20000;

function recordGroupLine(jid, message, sender, text) {
  if (!isGroupJid(jid)) return;

  const t = String(text || '').trim();
  if (t.length < 2) return;

  if (
    message?.key?.fromMe &&
    (t.startsWith('⌬') || t.includes('SITRI-NEL') || t.includes('𖤍') || isQuizBotEcho(message, t))
  ) {
    return;
  }

  const list = groupChatBuffer.get(jid) || [];
  list.push({
    name: String(getDisplayName(message, sender) || 'Membre').replace(/[+\d]{8,}/g, 'Membre').slice(0, 24),
    text: t.slice(0, 280),
    ts: Date.now()
  });
  if (list.length > 300) list.splice(0, list.length - 300);
  groupChatBuffer.set(jid, list);

  groupLinesPending.push({ jid, name: list[list.length - 1].name, text: list[list.length - 1].text, ts: list[list.length - 1].ts });
  if (groupLinesPending.length > 3000) groupLinesPending.splice(0, 1000);
}

const groupLinesPending = [];

async function flushGroupLines() {
  if (!groupLinesPending.length) return;
  const batch = groupLinesPending.splice(0, 300);
  for (let i = 0; i < batch.length; i++) {
    const l = batch[i];
    try {
      await executeDbWithRetry({
        sql: 'INSERT INTO group_lines (jid, name, text, ts) VALUES (?, ?, ?, ?)',
        args: [l.jid, l.name, l.text, l.ts]
      });
    } catch (error) {
      groupLinesPending.unshift(...batch.slice(i));
      logger.warn({ error: error?.message }, 'Xresume : sauvegarde des messages impossible.');
      return;
    }
  }
}

async function loadGroupLines(jid, count) {
  await flushGroupLines().catch(() => {});
  try {
    const res = await executeDbWithRetry({
      sql: 'SELECT name, text, ts FROM group_lines WHERE jid = ? ORDER BY id DESC LIMIT ?',
      args: [jid, count]
    });
    const rows = (res.rows || [])
      .map(r => ({ name: String(r.name), text: String(r.text), ts: Number(r.ts) }))
      .reverse();
    if (rows.length) return rows;
  } catch (error) {
    logger.warn({ error: error?.message }, 'Xresume : lecture des messages impossible.');
  }
  return (groupChatBuffer.get(jid) || []).slice(-count);
}

setInterval(() => flushGroupLines().catch(() => {}), 30000);
// On ne garde que 7 jours de messages
setInterval(() => {
  executeDbWithRetry({ sql: 'DELETE FROM group_lines WHERE ts < ?', args: [Date.now() - 7 * 24 * 3600 * 1000] }).catch(() => {});
}, 6 * 3600 * 1000);

function insightOnCooldown(jid, sender, key) {
  const id = `${key}:${jid}:${sender}`;
  const last = insightCooldowns.get(id) || 0;
  if (Date.now() - last < INSIGHT_COOLDOWN_MS) return true;
  insightCooldowns.set(id, Date.now());
  if (insightCooldowns.size > 500) insightCooldowns.delete(insightCooldowns.keys().next().value);
  return false;
}

// Modèles Groq actuels (Llama 3.3 70B, Qwen3 32B, Llama 4 Scout et Maverick sont retirés ou en voie de l'être)
const GROQ_FALLBACK_MODELS = [
  'openai/gpt-oss-120b',
  'qwen/qwen3.6-27b',
  'openai/gpt-oss-20b',
  'llama-3.1-8b-instant',
  'llama-3.3-70b-versatile'
];

// gpt-oss « réfléchit » avant de répondre : on limite la réflexion et on garde de la place pour la réponse
function groqModelTuning(model, maxTokens) {
  if (/gpt-oss/i.test(String(model))) return { reasoning_effort: 'low', max_tokens: Math.max(maxTokens, 1500) };
  return { max_tokens: maxTokens };
}

async function groqChat(messages, { model = CONFIG.groqModel, maxTokens = 800, temperature = 0.4, timeout = 40000 } = {}) {
  const isVision = Array.isArray(messages?.[0]?.content);
  const candidates = isVision
    ? [model, 'qwen/qwen3.6-27b']
    : [model, ...GROQ_FALLBACK_MODELS];

  const models = [...new Set(candidates)].filter(Boolean);
  let lastError = null;

  for (const m of models) {
    try {
      const res = await axios.post(
        'https://api.groq.com/openai/v1/chat/completions',
        { model: m, messages, temperature, ...groqModelTuning(m, maxTokens) },
        { headers: { Authorization: `Bearer ${CONFIG.groqKey}` }, timeout }
      );
      const out = String(res.data?.choices?.[0]?.message?.content || '')
        .replace(/<think>[\s\S]*?<\/think>/gi, '')
        .trim();
      if (out) {
        if (!isVision) CONFIG.groqModel = m;
        return out;
      }
    } catch (err) {
      lastError = err;
      const status = err?.response?.status;
      if (status === 429 || status === 404 || status === 400 || status >= 500) continue;
      throw err;
    }
  }
  throw lastError || new Error('Tous les modèles Groq sont temporairement saturés.');
}

function formatClockHm(ts) {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone: CLOCK_DEFAULT.tz,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date(ts));
}

async function handleResumeCommand(jid, message, sender, args) {
  if (!isGroupJid(jid)) {
    await sendReply(jid, '📝 Xresume fonctionne dans un groupe : je résume ce qui s’y est dit.', message);
    return;
  }
  if (!CONFIG.groqKey && !CONFIG.geminiKey) {
    await sendReply(jid, '⚠️ Le résumé a besoin d’une clé Groq ou Gemini, et aucune n’est configurée.', message);
    return;
  }
  if (insightOnCooldown(jid, sender, 'resume')) return;

  const wanted = Math.min(Math.max(parseInt(String(args || '').trim(), 10) || 100, 20), 250);
  const lines = await loadGroupLines(jid, wanted);

  if (lines.length < 5) {
    await sendReply(
      jid,
      '📝 Je n’ai pas encore assez de messages à résumer dans ce groupe : je retiens les messages que je vois passer (7 jours). Réessaie après quelques échanges.',
      message
    );
    return;
  }

  const transcript = lines.map(l => `${l.name} : ${l.text}`).join('\n');

  try {
    const resumeMessages =
      [
        {
          role: 'system',
          content:
            "Tu es Sitri-Nel, un bot WhatsApp décontracté. Tu résumes des conversations de groupe en français, sans rien inventer."
        },
        {
          role: 'user',
          content: `Voici les ${lines.length} derniers messages d'un groupe WhatsApp (du plus ancien au plus récent), au format « Nom : message ».

${transcript}

Fais un résumé pour quelqu'un qui revient après une absence, avec un ton naturel et décontracté :
• Sujets principaux (2 à 5 puces courtes)
• Infos ou décisions importantes (seulement s'il y en a)
• Moments marquants ou blagues (1 ou 2, seulement si pertinent)
• Qui a le plus parlé (3 noms maximum)
Règles : n'invente rien ; paraphrase, ne recopie pas de messages entiers ; n'écris aucun numéro de téléphone ; pas de titres, uniquement des puces « • » ; reste sous 1200 caractères.`
        }
      ];

    let summary = '';
    if (CONFIG.groqKey) {
      try {
        summary = await groqChat(resumeMessages, { maxTokens: 700, temperature: 0.4 });
      } catch (error) {
        logger.warn({ error: describeApiError(error) }, 'Xresume : Groq indisponible.');
      }
    }
    if (!summary && CONFIG.geminiKey) {
      summary = await geminiGenerate([{ text: resumeMessages.map(m => m.content).join('\n\n') }], {
        json: false,
        maxTokens: 900,
        temperature: 0.4
      });
    }

    if (!summary) throw new Error('Résumé vide.');

    await sendReply(
      jid,
      `📝 *RÉSUMÉ DU GROUPE*\n_${lines.length} messages • de ${formatClockHm(lines[0].ts)} à ${formatClockHm(lines[lines.length - 1].ts)} (heure du Bénin)_\n\n${summary.slice(0, 1500)}\n\n${SIGNATURE}`,
      message
    );
  } catch (error) {
    logger.warn({ error: describeApiError(error) }, 'Xresume : échec.');
    const why = isOwnerMessage(message) ? `\n_Détail : ${describeApiError(error)}_` : '';
    await sendReply(jid, `⚠️ Je n’arrive pas à produire le résumé pour le moment. Réessaie dans un instant.${why}`, message);
  }
}

// --- Xsource : identification d'une image (capture d'anime, fanart, texte)

function formatMmSs(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
}

async function searchTraceMoe(imageBuffer, mime = 'image/jpeg') {
  const headers = { 'Content-Type': mime };
  const key = cleanEnv(process.env.TRACE_MOE_KEY);
  if (key) headers['x-trace-key'] = key;

  const res = await axios.post('https://api.trace.moe/search?anilistInfo&cutBorders', imageBuffer, {
    headers,
    timeout: 25000,
    maxBodyLength: Infinity
  });

  const top = res.data?.result?.[0];
  if (!top) return null;

  const title = top.anilist?.title || {};
  return {
    similarity: Number(top.similarity) || 0,
    title: String(title.english || title.romaji || title.native || '').trim(),
    episode: top.episode ?? null,
    from: top.from ?? null
  };
}

// SauceNAO : manga, manhwa, illustrations, animé (clé gratuite sur saucenao.com -> SAUCENAO_KEY)
async function searchSauceNao(imageBuffer, mime = 'image/jpeg') {
  const key = cleanEnv(process.env.SAUCENAO_KEY || process.env.SAUCENAO_API_KEY);
  if (!key) return null;

  const form = new FormData();
  form.append('api_key', key);
  form.append('output_type', '2');
  form.append('numres', '6');
  form.append('db', '999');
  form.append('file', new Blob([imageBuffer], { type: mime }), mime === 'image/png' ? 'image.png' : 'image.jpg');

  const res = await fetch('https://saucenao.com/search.php', {
    method: 'POST',
    body: form,
    signal: AbortSignal.timeout(25000)
  });
  if (!res.ok) {
    let detail = '';
    try { detail = (await res.text()).replace(/\s+/g, ' ').slice(0, 180); } catch {}
    throw new Error(`SauceNAO ${res.status}${detail ? `: ${detail}` : ''}`);
  }

  const data = await res.json();
  return (data?.results || [])
    .map(item => {
      const d = item?.data || {};
      const title = String(d.eng_name || d.title || d.source || d.jp_name || d.material || '').trim();
      const url = Array.isArray(d.ext_urls) && d.ext_urls.length ? String(d.ext_urls[0]) : '';
      return {
        similarity: Number(item?.header?.similarity) || 0,
        db: String(item?.header?.index_name || '').replace(/^Index #\d+:\s*/, '').split(' - ')[0].slice(0, 40),
        title,
        part: d.part ? String(d.part) : '',
        time: d.est_time ? String(d.est_time).split(' / ')[0] : '',
        author: String(d.author_name || d.creator || d.member_name || '').slice(0, 60),
        url
      };
    })
    .filter(r => r.title || r.url)
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, 4);
}

// Hébergement temporaire (1 h) : nécessaire pour envoyer l'image à Google Lens
async function uploadTempImage(imageBuffer, mime = 'image/jpeg') {
  const fileName = mime === 'image/png' ? 'image.png' : 'image.jpg';

  const attempts = [
    async () => {
      const form = new FormData();
      form.append('reqtype', 'fileupload');
      form.append('time', '1h');
      form.append('fileToUpload', new Blob([imageBuffer], { type: mime }), fileName);
      const res = await fetch('https://litterbox.catbox.moe/resources/internals/api.php', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(30000)
      });
      const url = (await res.text()).trim();
      if (!res.ok || !/^https?:\/\//i.test(url)) throw new Error('Litterbox indisponible.');
      return url;
    },
    async () => {
      const form = new FormData();
      form.append('file', new Blob([imageBuffer], { type: mime }), fileName);
      const res = await fetch('https://tmpfiles.org/api/v1/upload', {
        method: 'POST',
        body: form,
        signal: AbortSignal.timeout(30000)
      });
      const data = await res.json();
      const link = String(data?.data?.url || '');
      if (!res.ok || !/^https?:\/\//i.test(link)) throw new Error('tmpfiles indisponible.');
      return link.replace(/^http:/, 'https:').replace('tmpfiles.org/', 'tmpfiles.org/dl/');
    }
  ];

  let lastError = null;
  for (const attempt of attempts) {
    try {
      return await attempt();
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('Hébergement temporaire indisponible.');
}

// Google Lens (via SerpAPI : SERPAPI_KEY, 100 recherches gratuites par mois)
function normalizeLensMatches(list) {
  return (Array.isArray(list) ? list : [])
    .slice(0, 12)
    .map(m => ({
      title: String(m.title || '').slice(0, 140),
      source: String(m.source || m.domain || '').slice(0, 40),
      link: String(m.link || m.url || '').slice(0, 300)
    }))
    .filter(m => m.title);
}

async function lensViaSerpApi(imageUrl) {
  const res = await axios.get('https://serpapi.com/search.json', {
    params: { engine: 'google_lens', url: imageUrl, api_key: CONFIG.serpApiKey, hl: 'fr' },
    timeout: 45000
  });
  return normalizeLensMatches(res.data?.visual_matches);
}

// Serper.dev : POST /lens (2 500 requêtes gratuites à l'inscription, 3 crédits par recherche)
async function lensViaSerper(imageUrl) {
  const res = await axios.post(
    'https://google.serper.dev/lens',
    { url: imageUrl, gl: 'fr', hl: 'fr' },
    { headers: { 'X-API-KEY': CONFIG.serperKey, 'Content-Type': 'application/json' }, timeout: 45000 }
  );
  const d = res.data || {};
  return normalizeLensMatches(d.organic || d.visual_matches || d.results || d.matches);
}

async function searchGoogleLens(imageBuffer, mime = 'image/jpeg') {
  if (!CONFIG.serpApiKey && !CONFIG.serperKey) return null;

  const imageUrl = await uploadTempImage(imageBuffer, mime);
  let firstError = null;

  if (CONFIG.serpApiKey) {
    try {
      return await lensViaSerpApi(imageUrl);
    } catch (error) {
      firstError = error;
      logger.warn({ error: describeApiError(error) }, 'Xlens : SerpApi indisponible.');
    }
  }

  if (CONFIG.serperKey) {
    try {
      return await lensViaSerper(imageUrl);
    } catch (error) {
      if (firstError) throw new Error(`SerpApi : ${describeApiError(firstError).slice(0, 90)} | Serper : ${describeApiError(error).slice(0, 90)}`);
      throw error;
    }
  }

  throw firstError;
}

function parseJsonLoose(raw) {
  const text = String(raw || '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return null;
  }
}

// Déduit l'œuvre quand PLUSIEURS résultats Google Lens concordent (sinon : rien)
async function inferWorkFromLens(matches) {
  if (!matches?.length || !CONFIG.groqKey) return null;

  const list = matches.map((m, i) => `${i + 1}. ${m.title} (${m.source})`).join('\n');
  const raw = await groqChat(
    [
      {
        role: 'system',
        content: "Tu identifies l'œuvre d'une image à partir de résultats de recherche visuelle. Tu ne devines jamais."
      },
      {
        role: 'user',
        content: `Titres de pages web visuellement proches d'une image :\n${list}\n\nDéduis le titre de l'œuvre (animé, manga, manhwa/webtoon, jeu, film, série...) UNIQUEMENT si plusieurs résultats concordent. Réponds en JSON : {"titre":"","type":"","certitude":0}. Si rien n'est clair, laisse "titre" vide.`
      }
    ],
    { maxTokens: 200, temperature: 0 }
  );
  return parseJsonLoose(raw);
}

const SOURCE_VISION_PROMPT = `Analyse cette image envoyée dans un groupe WhatsApp. Réponds uniquement en JSON :
{"type":"capture_anime|manga_manhwa|fanart|jeu|film_serie|texte|autre","titre":"","personnages":[],"description":"","texte":"","explication":"","certitude":0}
- "type" : capture_anime = image tirée d'un anime ; manga_manhwa = case de manga, manhwa ou webtoon ; fanart = dessin de fan ; jeu = jeu vidéo ; film_serie = film ou série ; texte = image surtout composée de texte (message, article, capture d'écran...) ; autre sinon.
- "titre" : titre de l'œuvre SEULEMENT si tu le reconnais avec confiance, sinon "".
- "personnages" : noms des personnages que tu reconnais avec confiance, sinon [].
- "description" : 1 à 2 phrases en français décrivant l'image (personnages, décor, ambiance, style graphique).
- "texte" : transcription fidèle du texte visible (vide s'il n'y en a pas).
- "explication" : si l'image contient du texte, explique son contenu en français simple en 2 à 4 phrases ; sinon "".
- "certitude" : nombre de 0 à 100.
N'invente rien : si tu n'es pas sûr de l'œuvre, laisse "titre" vide. Pour un fanart, indique que c'est un fanart.`;

async function analyzeImageWithVision(imageBuffer, mime = 'image/jpeg', prompt = SOURCE_VISION_PROMPT) {
  const model = cleanEnv(process.env.GROQ_VISION_MODEL) || 'qwen/qwen3.6-27b';
  const raw = await groqChat(
    [
      {
        role: 'user',
        content: [
          { type: 'text', text: prompt },
          { type: 'image_url', image_url: { url: `data:${mime};base64,${imageBuffer.toString('base64')}` } }
        ]
      }
    ],
    { model, maxTokens: 900, temperature: 0.2, timeout: 45000 }
  );

  const parsed = parseJsonLoose(raw);
  if (!parsed) throw new Error('Réponse de vision illisible.');
  return parsed;
}

function buildSourceReply({ trace, sauce, lens, vision, hint }) {
  const lines = [];
  const strongTrace = trace && trace.title && trace.similarity >= 0.92;
  const weakTrace = trace && trace.title && trace.similarity >= 0.8 && !strongTrace;
  const topSauce = Array.isArray(sauce) && sauce.length ? sauce[0] : null;
  const sureSauce = topSauce && topSauce.title && topSauce.similarity >= 85;
  const lensOk = lens && lens.titre && Number(lens.certitude) >= 60;
  const found = Boolean(strongTrace || sureSauce || lensOk);

  if (strongTrace) {
    lines.push('📺 *Capture d’anime reconnue*');
    lines.push(`• Anime : *${trace.title}*`);
    lines.push(
      `• Épisode : ${trace.episode ?? 'inconnu'}${trace.from !== null ? ` (vers ${formatMmSs(trace.from)})` : ''}`
    );
    lines.push(`• Fiabilité : ${Math.round(trace.similarity * 100)} %`);
  } else if (sureSauce) {
    lines.push('🔎 *Source trouvée*');
    lines.push(`• Œuvre : *${topSauce.title}*`);
    if (topSauce.part) lines.push(`• Épisode / chapitre : ${topSauce.part}${topSauce.time ? ` (vers ${topSauce.time})` : ''}`);
    if (topSauce.author) lines.push(`• Auteur : ${topSauce.author}`);
    lines.push(`• Fiabilité : ${Math.round(topSauce.similarity)} %${topSauce.db ? ` (${topSauce.db})` : ''}`);
    if (topSauce.url) lines.push(`• Lien : ${topSauce.url}`);
  } else if (lensOk) {
    lines.push('🌐 *Recherche visuelle (type Google Lens)*');
    lines.push(`• Œuvre probable : *${lens.titre}*${lens.type ? ` (${lens.type})` : ''}`);
    lines.push('• Plusieurs résultats concordent, à vérifier si besoin.');
  } else if (vision) {
    const labels = {
      capture_anime: '📺 *Capture d’anime*',
      manga_manhwa: '📖 *Case de manga / manhwa / webtoon*',
      fanart: '🎨 *Fanart* (dessin de fan)',
      jeu: '🎮 *Jeu vidéo*',
      film_serie: '🎬 *Film / série*',
      texte: '📝 *Image contenant du texte*',
      autre: '🖼️ *Image*'
    };
    lines.push(labels[vision.type] || labels.autre);
    lines.push('⚠️ Aucun moteur de recherche n’a trouvé la source exacte : ce qui suit vient de l’analyse de l’image.');
    if (vision.titre) lines.push(`• Œuvre possible : *${vision.titre}* (pas certain)`);
    if (Array.isArray(vision.personnages) && vision.personnages.length) {
      lines.push(`• Personnage(s) : ${vision.personnages.slice(0, 4).join(', ')}`);
    }
  } else if (weakTrace || (topSauce && topSauce.title && topSauce.similarity >= 70)) {
    lines.push('🤔 Je ne suis pas certaine de la source, voici ma meilleure piste.');
  } else {
    lines.push('🤔 Je n’ai pas réussi à identifier cette image.');
  }

  // Piste secondaire quand la correspondance est moyenne
  if (!found && topSauce && topSauce.title && topSauce.similarity >= 70) {
    lines.push('', `💡 Piste : *${topSauce.title}* (${Math.round(topSauce.similarity)} %), à vérifier.`);
  }

  if (!found && weakTrace) {
    lines.push(
      '',
      `💡 Piste : *${trace.title}* (${Math.round(trace.similarity * 100)} %)${trace.episode ? `, épisode ${trace.episode}` : ''}, à vérifier.`
    );
  }

  if (vision) {
    if (vision.description) lines.push('', `🖼️ ${String(vision.description).slice(0, 300)}`);
    if (vision.texte) lines.push('', `📝 *Texte :* ${String(vision.texte).slice(0, 500)}`);
    if (vision.explication) lines.push('', `🧠 *Explication :* ${String(vision.explication).slice(0, 600)}`);
  }

  if (hint) lines.push('', hint);
  lines.push('', SIGNATURE);
  return lines.join('\n');
}

// Réduit l'image en JPEG : sharp, sinon canvas, sinon l'image d'origine si elle est déjà JPEG/PNG
async function prepareImageForAnalysis(buffer) {
  try {
    const sharpMod = await import('sharp');
    const sharpFn = sharpMod.default || sharpMod;
    const out = await sharpFn(buffer)
      .rotate()
      .resize({ width: 1280, height: 1280, fit: 'inside', withoutEnlargement: true })
      .jpeg({ quality: 82 })
      .toBuffer();
    return { buffer: out, mime: 'image/jpeg' };
  } catch (error) {
    logger.warn({ error: error?.message }, 'Xsource : sharp indisponible, essai avec canvas.');
  }

  try {
    if (loadImageFn && createCanvasFn) {
      const img = await loadImageFn(buffer);
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const canvas = createCanvasFn(Math.max(1, Math.round(img.width * scale)), Math.max(1, Math.round(img.height * scale)));
      canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
      return { buffer: canvas.toBuffer('image/jpeg', 82), mime: 'image/jpeg' };
    }
  } catch (error) {
    logger.warn({ error: error?.message }, 'Xsource : canvas indisponible.');
  }

  const isJpeg = buffer[0] === 0xff && buffer[1] === 0xd8;
  const isPng = buffer.toString('ascii', 1, 4) === 'PNG';
  if ((isJpeg || isPng) && buffer.length <= 4 * 1024 * 1024) {
    return { buffer, mime: isPng ? 'image/png' : 'image/jpeg' };
  }
  return null;
}

async function handleSourceCommand(jid, message, sender) {
  if (insightOnCooldown(jid, sender, 'source')) return;

  let media = null;
  try {
    media = await downloadTargetMediaBuffer(message, 'image');
  } catch (error) {
    logger.warn({ error: error?.message }, 'Xsource : image illisible.');
  }

  if (!media?.buffer) {
    await sendReply(
      jid,
      '🔎 Réponds à une image avec Xsource (ou envoie l’image avec Xsource en légende), et je cherche d’où elle vient.',
      message
    );
    return;
  }

  await sendReply(jid, '🔎 Analyse de l’image en cours...', message);

  const prepared = await prepareImageForAnalysis(media.buffer);
  if (!prepared) {
    await sendReply(jid, '⚠️ Je n’arrive pas à lire cette image (format non pris en charge).', message);
    return;
  }

  const warn = (name, error) => {
    logger.warn({ error: error?.response?.status || error?.message }, `Xsource : ${name} indisponible.`);
    return null;
  };

  // Tous les moteurs en parallèle : animé (trace.moe), manga/manhwa/illustrations (SauceNAO),
  // recherche visuelle web (Google Lens), analyse de l'image par l'IA
  const [trace, sauce, lensMatches, vision] = await Promise.all([
    searchTraceMoe(prepared.buffer, prepared.mime).catch(e => warn('trace.moe', e)),
    searchSauceNao(prepared.buffer, prepared.mime).catch(e => warn('SauceNAO', e)),
    searchGoogleLens(prepared.buffer, prepared.mime).catch(e => warn('Google Lens', e)),
    CONFIG.groqKey ? analyzeImageWithVision(prepared.buffer, prepared.mime).catch(e => warn('vision', e)) : null
  ]);

  const lens = await inferWorkFromLens(lensMatches).catch(e => warn('analyse Lens', e));

  const noEngineKeys = !cleanEnv(process.env.SAUCENAO_KEY || process.env.SAUCENAO_API_KEY) && !CONFIG.serpApiKey;
  const hint =
    noEngineKeys && isOwnerMessage(message)
      ? 'ℹ️ Pour une vraie recherche type Google Lens, ajoute SAUCENAO_KEY (gratuit sur saucenao.com) et SERPAPI_KEY (serpapi.com) dans tes variables.'
      : '';

  await sendReply(jid, buildSourceReply({ trace, sauce, lens, vision, hint }), message);
}


// --- Xstock : stock de questions (jamais posées / total) pour chaque catégorie et niveau
async function handleStockCommand(jid, message) {
  const lines = ['📦 *Stock de questions* (jamais posées / total)', ''];

  for (const category of ['multivers', 'cg']) {
    const history = await loadQuizHistory(category);
    const parts = [];

    for (const [level, label] of quizLevelsFor(category).map(l => [l, l === 'eleve' ? 'difficile' : l])) {
      const texts = bankQuestionTexts(category, level);
      if (!quizAiDisabled()) {
        for (const row of await quizReserveRows(category, level)) {
          try {
            texts.push(String(JSON.parse(String(row.payload)).question || ''));
          } catch {}
        }
      }
      const fresh = texts.filter(t => !history.keys.has(`q:${normalizeLoose(t)}`)).length;
      parts.push(`${label} ${fresh}/${texts.length}`);
    }
    lines.push(`${category === 'multivers' ? '🌌 Multivers' : '🧠 Culture générale'} : ${parts.join(' • ')}`);
  }

  lines.push(
    '',
    quizAiDisabled()
      ? '⚠️ Questions IA désactivées : seule la banque est utilisée.'
      : `🤖 Génération IA active (objectif : ${QUIZ_FRESH_TARGET} questions neuves par niveau, ${QUIZ_RESERVE_DAILY_BATCHES} lots par jour au maximum).`
  );
  await sendReply(jid, lines.join('\n'), message);
}

// --- Xdiag : teste tous les services d'IA et de recherche et dit ce qui ne va pas
async function handleDiagCommand(jid, message) {
  await sendReply(jid, '🩺 Diagnostic en cours...', message);
  const lines = ['🩺 *Diagnostic des services*', ''];

  // Groq
  if (!CONFIG.groqKey) lines.push('❌ Groq : clé absente (GROQ_API_KEY)');
  else {
    try {
      await groqChat([{ role: 'user', content: 'Réponds uniquement : OK' }], { maxTokens: 20, temperature: 0, timeout: 20000 });
      lines.push(`✅ Groq (texte) : ${CONFIG.groqModel}`);
    } catch (error) {
      lines.push(`❌ Groq (texte) : ${describeApiError(error)}`);
    }
    try {
      const res = await axios.get(`${GROQ_BASE}/models`, { headers: { Authorization: `Bearer ${CONFIG.groqKey}` }, timeout: 10000 });
      const all = (res.data?.data || []).map(m => m.id);
      const ids = all.filter(id => !/whisper|guard|tts|audio/i.test(id));
      lines.push(`   Modèles Groq disponibles : ${ids.slice(0, 8).join(', ')}${ids.length > 8 ? '…' : ''}`);
      const stt = all.filter(id => /whisper/i.test(id));
      lines.push(`   Écoute des vocaux (Groq) : ${stt.length ? stt.join(', ') : 'aucun modèle whisper (Gemini servira de secours)'}`);
    } catch (error) {
      lines.push(`   Liste des modèles Groq : ${describeApiError(error)}`);
    }
  }

  // Gemini
  if (!CONFIG.geminiKey) lines.push('❌ Gemini : clé absente (GEMINI_API_KEY)');
  else {
    try {
      await geminiGenerate([{ text: 'Réponds uniquement : OK' }], { json: false, maxTokens: 20, timeout: 20000 });
      lines.push(`✅ Gemini : ${lastGeminiModel}`);
    } catch (error) {
      lines.push(`❌ Gemini : ${describeApiError(error)}`);
    }
  }

  // SerpApi (la consultation du compte ne consomme aucune recherche)
  if (!CONFIG.serpApiKey) lines.push('❌ SerpApi : clé absente (SERPAPI_API_KEY)');
  else {
    try {
      const res = await axios.get('https://serpapi.com/account.json', { params: { api_key: CONFIG.serpApiKey }, timeout: 15000 });
      const d = res.data || {};
      lines.push(`✅ SerpApi : ${d.plan_name || 'plan inconnu'} • recherches restantes : ${d.total_searches_left ?? d.plan_searches_left ?? '?'}`);
    } catch (error) {
      lines.push(`❌ SerpApi : ${describeApiError(error)}`);
    }
  }

  // OpenRouter (secours gratuit pour la vision) et Serper (secours de Google Lens)
  if (!CONFIG.openrouterKey) lines.push('➖ OpenRouter : pas de clé (secours gratuit pour la vision)');
  else {
    try {
      await axios.get('https://openrouter.ai/api/v1/auth/key', { headers: { Authorization: `Bearer ${CONFIG.openrouterKey}` }, timeout: 15000 });
      const models = await listOpenRouterVisionModels().catch(() => []);
      lines.push(`✅ OpenRouter : clé valide • modèles gratuits avec vision : ${models.length}`);
    } catch (error) {
      lines.push(`❌ OpenRouter : ${describeApiError(error)}`);
    }
  }
  lines.push(CONFIG.serperKey ? '✅ Serper : clé présente (secours de Google Lens)' : '➖ Serper : pas de clé (facultatif)');

  // ElevenLabs
  if (!elevenLabsConfigured()) lines.push('➖ ElevenLabs : non configuré (ELEVENLABS_API_KEY + ELEVENLABS_VOICE_ID)');
  else {
    const headers = { 'xi-api-key': ELEVEN_CONFIG.key };
    try {
      const res = await axios.get('https://api.elevenlabs.io/v1/user/subscription', { headers, timeout: 15000 });
      const d = res.data || {};
      lines.push(`✅ ElevenLabs : plan ${d.tier || '?'} • ${d.character_count ?? '?'} / ${d.character_limit ?? '?'} caractères utilisés`);
    } catch (error) {
      lines.push(`⚠️ ElevenLabs (abonnement) : ${describeApiError(error)}`);
    }
    try {
      await axios.get(`https://api.elevenlabs.io/v1/voices/${encodeURIComponent(ELEVEN_CONFIG.voiceId)}`, { headers, timeout: 15000 });
      lines.push('✅ ElevenLabs : voix trouvée');
    } catch (error) {
      lines.push(`❌ ElevenLabs (voix) : ${describeApiError(error)}`);
    }
    if (!elevenLabsAvailable()) lines.push(`⏸️ ElevenLabs en pause automatique (${elevenLastError || 'erreur'})`);
  }

  // trace.moe
  try {
    const res = await axios.get('https://api.trace.moe/me', { timeout: 10000 });
    const left = Number(res.data?.quota) - Number(res.data?.quotaUsed);
    lines.push(`✅ trace.moe : ${Number.isFinite(left) ? `${left} requêtes restantes ce mois` : 'accessible'}`);
  } catch (error) {
    lines.push(`❌ trace.moe : ${describeApiError(error)}`);
  }

  lines.push(cleanEnv(process.env.SAUCENAO_KEY || process.env.SAUCENAO_API_KEY) ? '✅ SauceNAO : clé présente' : '➖ SauceNAO : pas de clé (facultatif)');

  // Voix
  let edge = 'installé';
  try {
    await import('msedge-tts');
  } catch {
    edge = 'NON installé (voix Google de repli)';
  }
  lines.push(`🎙️ Voix : msedge-tts ${edge} • dernier vocal : ${lastVoiceEngine}`);
  try {
    const parts = [];
    for (const category of ['multivers', 'cg']) {
      const counts = [];
      for (const level of quizLevelsFor(category)) counts.push((await quizReserveRows(category, level)).length);
      parts.push(`${category} ${counts.join('/')}`);
    }
    lines.push(
      `🧠 Questions IA : ${quizAiDisabled() ? 'désactivées (clé Gemini/Groq/OpenRouter absente ou QUIZ_AI=0)' : 'actives'} • réserve facile/moyen/intermédiaire(CG, Multivers)/difficile : ${parts.join(' • ')}`
    );
  } catch {
    lines.push(`🧠 Questions IA : ${quizAiDisabled() ? 'désactivées' : 'actives'}`);
  }

  await sendReply(jid, lines.join('\n'), message);
}

// --- Xlens : analyse complète d'une image (œuvre, personnages, scène, texte) en croisant plusieurs moteurs
// Gemini Vision (image envoyée en base64, sans hébergement) + Google Lens (SerpApi) + trace.moe (+ SauceNAO si la clé existe)
// Variables : GEMINI_API_KEY, GEMINI_VISION_MODEL (défaut gemini-2.5-flash), SERPAPI_API_KEY. Sans clé Gemini : repli sur Groq Vision.

let lastGeminiModel = 'aucun appel réussi depuis le démarrage';

// Message d'erreur lisible pour une API (code HTTP + détail)
function describeApiError(error) {
  const status = error?.response?.status;
  let body = error?.response?.data;
  if (Buffer.isBuffer(body) || body instanceof ArrayBuffer) {
    try {
      body = JSON.parse(Buffer.from(body).toString('utf8'));
    } catch {
      body = null;
    }
  }
  const raw = body?.error ?? body?.detail;
  const detail = typeof raw === 'string' ? raw : raw?.message || error?.message || 'erreur';
  return `${status ? `${status} ` : ''}${String(detail).replace(/\s+/g, ' ').slice(0, error?.response ? 110 : 320)}`;
}

// Essaie plusieurs modèles Gemini : celui de GEMINI_VISION_MODEL, puis des modèles de secours (quotas séparés)
async function geminiGenerate(parts, { maxTokens = 1800, json = true, timeout = 45000, temperature = 0.2 } = {}) {
  const models = [
    ...new Set([
      cleanEnv(process.env.GEMINI_VISION_MODEL),
      'gemini-2.5-flash',
      'gemini-2.5-flash-lite',
      'gemini-2.0-flash',
      'gemini-flash-latest'
    ])
  ].filter(Boolean);
  let lastError = null;

  for (const model of models) {
    try {
      const generationConfig = { temperature, maxOutputTokens: maxTokens };
      if (json) generationConfig.responseMimeType = 'application/json';
      if (/2\.5-flash/.test(model)) generationConfig.thinkingConfig = { thinkingBudget: 0 };

      const res = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        { contents: [{ role: 'user', parts }], generationConfig },
        { headers: { 'Content-Type': 'application/json', 'x-goog-api-key': CONFIG.geminiKey }, timeout }
      );

      const text = (res.data?.candidates?.[0]?.content?.parts || [])
        .map(p => p.text || '')
        .join('')
        .trim();
      if (!text) {
        const why = res.data?.promptFeedback?.blockReason || res.data?.candidates?.[0]?.finishReason || 'inconnue';
        throw new Error(`Gemini : réponse vide (${why})`);
      }
      lastGeminiModel = model;
      return text;
    } catch (error) {
      lastError = error;
      const status = error?.response?.status;
      if (status === 401 || status === 403) break; // clé refusée : inutile d'essayer un autre modèle
    }
  }
  throw lastError || new Error('Gemini indisponible.');
}

function buildLensVisionPrompt(question = '') {
  return `Analyse cette image envoyée dans un groupe WhatsApp. Réponds uniquement en JSON :
{"type":"capture_anime|manga_manhwa|fanart|jeu|film_serie|photo_reelle|texte|autre","titre":"","personnages":[],"description":"","texte":"","explication":"","reponse":"","certitude":0}
- "type" : capture_anime = image tirée d'un anime ; manga_manhwa = case de manga, manhwa ou webtoon ; fanart = dessin de fan ; jeu = jeu vidéo ; film_serie = film ou série ; photo_reelle = photo de personnes réelles ou de lieux réels ; texte = image surtout composée de texte (message, article, capture d'écran...) ; autre sinon.
- "titre" : titre de l'œuvre SEULEMENT si tu le reconnais avec confiance, sinon "".
- "personnages" : noms des personnages de FICTION que tu reconnais avec confiance, sinon [].
- "description" : 2 à 3 phrases en français décrivant la scène (personnages, décor, action, ambiance, style graphique).
- "texte" : transcription fidèle du texte visible (vide s'il n'y en a pas).
- "explication" : si l'image contient du texte, explique son contenu en français simple en 2 à 4 phrases ; sinon "".
- "reponse" : ${question ? `réponse précise et exacte à la question de l'utilisateur : « ${question} »` : 'laisse vide'}.
- "certitude" : nombre de 0 à 100 sur l'identification de l'œuvre.
Règles : n'invente rien, laisse "titre" vide si tu n'es pas sûr. N'identifie JAMAIS une personne réelle d'après son visage : décris seulement la scène, les vêtements, le lieu et le texte visible. Tu peux nommer des personnages de fiction (animé, manga, jeux, films d'animation).`;
}

// OpenRouter : modèles GRATUITS qui comprennent les images (liste récupérée automatiquement, les plus gros d'abord)
let openRouterVisionModels = null;
let openRouterModelsAt = 0;

async function listOpenRouterVisionModels() {
  if (openRouterVisionModels && Date.now() - openRouterModelsAt < 6 * 3600 * 1000) return openRouterVisionModels;

  const res = await axios.get('https://openrouter.ai/api/v1/models', { timeout: 15000 });
  const size = id => Number((String(id).match(/(\d+)b/i) || [])[1]) || 0;

  const models = (res.data?.data || [])
    .filter(m => String(m.id).endsWith(':free') && (m.architecture?.input_modalities || []).includes('image'))
    .sort((a, b) => size(b.id) - size(a.id) || (b.context_length || 0) - (a.context_length || 0))
    .map(m => m.id);

  openRouterVisionModels = models;
  openRouterModelsAt = Date.now();
  return models;
}

async function analyzeImageWithOpenRouter(imageBuffer, mime, prompt) {
  const forced = cleanEnv(process.env.OPENROUTER_VISION_MODEL);
  const models = forced ? [forced] : (await listOpenRouterVisionModels()).slice(0, 3);
  if (!models.length) throw new Error('aucun modèle gratuit avec vision pour le moment');

  let lastError = null;
  for (const model of models) {
    try {
      const res = await axios.post(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          model,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: prompt },
                { type: 'image_url', image_url: { url: `data:${mime};base64,${imageBuffer.toString('base64')}` } }
              ]
            }
          ],
          temperature: 0.2,
          max_tokens: 1200
        },
        {
          headers: { Authorization: `Bearer ${CONFIG.openrouterKey}`, 'Content-Type': 'application/json', 'X-Title': 'Sitri-Nel' },
          timeout: 60000
        }
      );
      if (res.data?.error) throw new Error(String(res.data.error.message || 'erreur OpenRouter'));
      const text = String(res.data?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
      const parsed = parseJsonLoose(text);
      if (!parsed) throw new Error('réponse illisible');
      return parsed;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

// Analyse de l'image : Gemini, puis OpenRouter (gratuit), puis Groq
async function analyzeImageWithGemini(imageBuffer, mime = 'image/jpeg', question = '') {
  const prompt = buildLensVisionPrompt(question);
  const errors = [];
  const fail = (name, error) => {
    errors.push(`${name} : ${describeApiError(error).slice(0, 90)}`);
    logger.warn({ error: describeApiError(error) }, `Xlens : ${name} (vision) indisponible.`);
  };

  if (CONFIG.geminiKey) {
    try {
      const text = await geminiGenerate([
        { text: prompt },
        { inline_data: { mime_type: mime, data: imageBuffer.toString('base64') } }
      ]);
      const parsed = parseJsonLoose(text);
      if (!parsed) throw new Error('Réponse Gemini illisible.');
      return { ...parsed, engine: 'Gemini Vision' };
    } catch (error) {
      fail('Gemini', error);
    }
  }

  if (CONFIG.openrouterKey) {
    try {
      return { ...(await analyzeImageWithOpenRouter(imageBuffer, mime, prompt)), engine: 'OpenRouter Vision' };
    } catch (error) {
      fail('OpenRouter', error);
    }
  }

  if (CONFIG.groqKey) {
    try {
      return { ...(await analyzeImageWithVision(imageBuffer, mime, prompt)), engine: 'Groq Vision' };
    } catch (error) {
      fail('Groq', error);
    }
  }

  throw new Error(errors.length ? errors.join(' | ') : 'Aucune IA de vision configurée (GEMINI_API_KEY, OPENROUTER_API_KEY ou GROQ_API_KEY).');
}

// Mots trop généraux pour identifier une œuvre dans les titres de pages web
const LENS_GENERIC_WORDS = new Set([
  'anime', 'animes', 'manga', 'mangas', 'manhwa', 'manhua', 'webtoon', 'wallpaper', 'wallpapers', 'picture', 'pictures',
  'profile', 'pics', 'pic', 'photo', 'photos', 'image', 'images', 'ideas', 'idea', 'idees', 'check', 'out', 'fan', 'art',
  'fanart', 'character', 'characters', 'personnage', 'personnages', 'personajes', 'episode', 'episodes', 'season', 'saison',
  'official', 'officiel', 'wiki', 'fandom', 'pinterest', 'reddit', 'youtube', 'crunchyroll', 'netflix', 'best', 'top',
  'cute', 'gif', 'gifs', 'tumblr', 'twitter', 'instagram', 'facebook', 'imgur', 'anyone', 'have', 'does', 'from', 'the',
  'and', 'for', 'with', 'you', 'your', 'this', 'that', 'what', 'why', 'how', 'who', 'are', 'was', 'were', 'all', 'new',
  'more', 'free', 'download', 'fond', 'ecran', 'pour', 'dans', 'avec', 'sur', 'les', 'des', 'par', 'wallpaperaccess',
  'wallpapercave', 'alphacoders', 'zerochan', 'pixiv', 'deviantart', 'aesthetic', 'edit', 'edits', 'cosplay', 'meme',
  'memes', 'screenshot', 'screenshots', 'scene', 'scenes', 'quotes', 'quote', 'icons', 'icon', 'banner', 'cover', 'covers'
]);

// Sans IA : un nom qui revient dans plusieurs titres de pages similaires est très probablement l'œuvre
function inferWorkHeuristic(matches) {
  const docs = (matches || []).map(m =>
    normalizeLoose(m.title)
      .split(' ')
      .filter(w => w.length >= 3 && !LENS_GENERIC_WORDS.has(w) && !QUIZ_STOPWORDS.has(w))
  );

  const grams = new Map();
  docs.forEach(words => {
    const seen = new Set();
    for (let n = 4; n >= 2; n--) {
      for (let i = 0; i + n <= words.length; i++) {
        const gram = words.slice(i, i + n).join(' ');
        if (seen.has(gram)) continue;
        seen.add(gram);
        const entry = grams.get(gram) || { docs: 0, n };
        entry.docs++;
        grams.set(gram, entry);
      }
    }
  });

  let best = null;
  for (const [gram, entry] of grams) {
    if (entry.docs < 2) continue;
    if (!best || entry.docs > best.docs || (entry.docs === best.docs && entry.n > best.n)) best = { gram, ...entry };
  }
  if (!best) return null;

  const titre = best.gram.replace(/\b\p{L}/gu, c => c.toUpperCase());
  return { titre, type: '', certitude: Math.min(80, 60 + (best.docs - 2) * 8), source: 'recoupement des titres' };
}

// Déduit l'œuvre depuis les pages Google Lens : IA (Groq puis Gemini), sinon recoupement des titres
async function inferWorkForLens(matches) {
  if (!matches?.length) return null;
  let result = null;

  try {
    if (CONFIG.groqKey) result = await inferWorkFromLens(matches);
  } catch (error) {
    logger.warn({ error: describeApiError(error) }, 'Xlens : déduction Groq impossible.');
  }

  if ((!result || !result.titre) && CONFIG.geminiKey) {
    try {
      const list = matches.map((m, i) => `${i + 1}. ${m.title} (${m.source})`).join('\n');
      const text = await geminiGenerate(
        [
          {
            text: `Titres de pages web visuellement proches d'une image :\n${list}\n\nDéduis le titre de l'œuvre (animé, manga, manhwa/webtoon, jeu, film, série...) UNIQUEMENT si plusieurs résultats concordent. Ne nomme jamais une personne réelle. Réponds en JSON : {"titre":"","type":"","certitude":0}. Si rien n'est clair, laisse "titre" vide.`
          }
        ],
        { maxTokens: 300, timeout: 25000 }
      );
      result = parseJsonLoose(text);
    } catch (error) {
      logger.warn({ error: describeApiError(error) }, 'Xlens : déduction Gemini impossible.');
    }
  }

  if (result?.titre && Number(result.certitude) >= 60) return result;
  return inferWorkHeuristic(matches) || result;
}

function lensTitlesMatch(a, b) {
  const na = normalizeLoose(a);
  const nb = normalizeLoose(b);
  if (!na || !nb) return false;
  if (na === nb || na.includes(nb) || nb.includes(na)) return true;

  const ta = new Set(significantTokens(a));
  const tb = significantTokens(b);
  if (!ta.size || !tb.length) return false;
  const common = tb.filter(t => ta.has(t)).length;
  return common / Math.min(ta.size, tb.length) >= 0.6;
}

function buildLensReply({ vision, lensMatches, lensWork, trace, sauce, question, engines, hint, problems = [] }) {
  const topSauce = Array.isArray(sauce) && sauce.length ? sauce[0] : null;
  const strongTrace = trace && trace.title && trace.similarity >= 0.92;
  const sureSauce = topSauce && topSauce.title && topSauce.similarity >= 85;
  const lensTitle = lensWork?.titre && Number(lensWork.certitude) >= 60 ? String(lensWork.titre) : '';
  const visionTitle = vision?.titre && Number(vision.certitude) >= 50 ? String(vision.titre) : '';
  const realPhoto = vision?.type === 'photo_reelle';

  // Recoupement : chaque moteur vote pour un titre, on garde celui que le plus de moteurs confirment
  const votes = [];
  if (!realPhoto) {
    if (strongTrace) votes.push({ source: 'trace.moe', title: trace.title });
    if (sureSauce) votes.push({ source: 'SauceNAO', title: topSauce.title });
    if (lensTitle) votes.push({ source: 'Google Lens', title: lensTitle });
    if (visionTitle) votes.push({ source: vision.engine || 'Vision', title: visionTitle });
  }

  let best = null;
  for (const vote of votes) {
    const supporters = votes.filter(v => lensTitlesMatch(v.title, vote.title)).map(v => v.source);
    if (!best || supporters.length > best.sources.length) best = { title: vote.title, sources: supporters };
  }

  const lines = ['🔎 *Xlens*', ''];

  if (best) {
    const confirmed = best.sources.length >= 2;
    lines.push(`🎯 *Œuvre :* ${best.title}`);
    lines.push(
      confirmed
        ? `✅ Recoupé par ${best.sources.join(' + ')}`
        : `⚠️ Une seule source (${best.sources[0]}), à vérifier`
    );
    if (strongTrace && lensTitlesMatch(trace.title, best.title)) {
      lines.push(
        `🎬 *Épisode :* ${trace.episode ?? 'inconnu'}${trace.from !== null ? ` (vers ${formatMmSs(trace.from)})` : ''}`
      );
    }
  } else if (!realPhoto) {
    lines.push('🤔 Aucune source sûre trouvée pour cette image.');
    const weak = trace && trace.title && trace.similarity >= 0.8 ? trace : null;
    if (weak) lines.push(`💡 Piste faible : ${weak.title} (${Math.round(weak.similarity * 100)} %), à vérifier.`);
    else if (topSauce && topSauce.title && topSauce.similarity >= 70) {
      lines.push(`💡 Piste faible : ${topSauce.title} (${Math.round(topSauce.similarity)} %), à vérifier.`);
    }
  }

  if (Array.isArray(vision?.personnages) && vision.personnages.length && !realPhoto) {
    lines.push(`👤 *Personnage(s) :* ${vision.personnages.slice(0, 5).join(', ')}`);
  }
  if (vision?.description) lines.push('', `🖼️ *Scène :* ${String(vision.description).slice(0, 400)}`);
  if (vision?.texte) lines.push('', `📝 *Texte :* ${String(vision.texte).slice(0, 500)}`);
  if (vision?.explication) lines.push('', `🧠 *Explication :* ${String(vision.explication).slice(0, 600)}`);

  if (question) {
    lines.push('', `❓ *Ta question :* ${question}`);
    lines.push(`💬 *Réponse :* ${vision?.reponse ? String(vision.reponse).slice(0, 600) : 'je n’ai pas trouvé de réponse fiable.'}`);
  }

  if (!realPhoto && Array.isArray(lensMatches) && lensMatches.length) {
    const top = lensMatches.slice(0, 3).map(m => `• ${m.title}${m.source ? ` (${m.source})` : ''}`);
    lines.push('', '🌐 *Pages similaires (Google Lens) :*', ...top);
  }

  if (!vision) lines.push('', '🖼️ Description indisponible pour le moment (l’analyse par IA n’a pas répondu).');

  lines.push('', `⚙️ ${engines}`);
  if (problems.length) lines.push(`⚠️ Indisponible : ${problems.join(' • ')}`);
  if (hint) lines.push(hint);
  lines.push('', SIGNATURE);
  return lines.join('\n').replace(/\n{3,}/g, '\n\n');
}

async function handleLensCommand(jid, message, sender, args = '', bare = false) {
  let media = null;
  try {
    media = await downloadTargetMediaBuffer(message, 'image');
  } catch (error) {
    logger.warn({ error: error?.message }, 'Xlens : image illisible.');
  }

  if (!media?.buffer) {
    if (bare) return; // « lens » écrit sans X et sans image : on ignore
    await sendReply(
      jid,
      '🔎 Réponds à une image avec Xlens (avec ou sans question), ou envoie l’image avec Xlens en légende.',
      message
    );
    return;
  }

  if (insightOnCooldown(jid, sender, 'lens')) return;

  await sendReply(jid, '🔎 Xlens : analyse en cours (Gemini Vision, Google Lens, trace.moe)...', message);

  const prepared = await prepareImageForAnalysis(media.buffer);
  if (!prepared) {
    await sendReply(jid, '⚠️ Je n’arrive pas à lire cette image (format non pris en charge).', message);
    return;
  }

  const question = String(args || '').trim().slice(0, 300);
  const failed = [];
  const warn = (name, error) => {
    failed.push(`${name} (${describeApiError(error)})`);
    logger.warn({ error: describeApiError(error) }, `Xlens : ${name} indisponible.`);
    return null;
  };

  // Tous les moteurs en parallèle
  const [vision, lensMatches, trace, sauce] = await Promise.all([
    analyzeImageWithGemini(prepared.buffer, prepared.mime, question).catch(e => warn('Vision', e)),
    searchGoogleLens(prepared.buffer, prepared.mime).catch(e => warn('Google Lens', e)),
    searchTraceMoe(prepared.buffer, prepared.mime).catch(e => warn('trace.moe', e)),
    searchSauceNao(prepared.buffer, prepared.mime).catch(e => warn('SauceNAO', e))
  ]);

  const lensWork = lensMatches?.length ? await inferWorkForLens(lensMatches).catch(e => warn('analyse Lens', e)) : null;

  const used = [];
  if (vision) used.push(vision.engine || 'Vision');
  if (lensMatches) used.push('Google Lens');
  if (trace) used.push('trace.moe');
  if (sauce) used.push('SauceNAO');
  const engines = used.length ? `Moteurs : ${used.join(', ')}` : 'Aucun moteur n’a répondu';

  const tips = [];
  if (!cleanEnv(process.env.SAUCENAO_KEY || process.env.SAUCENAO_API_KEY)) tips.push('SAUCENAO_KEY (gratuit, saucenao.com : manga, manhwa, illustrations)');
  if (!CONFIG.serperKey) tips.push('SERPER_API_KEY (serper.dev, 2 500 requêtes gratuites : secours de Google Lens)');
  if (!CONFIG.openrouterKey) tips.push('OPENROUTER_API_KEY (openrouter.ai : modèles gratuits avec vision)');
  if (!CONFIG.geminiKey) tips.push('GEMINI_API_KEY');
  const hint = isOwnerMessage(message) && tips.length && (failed.length || !vision) ? `ℹ️ Pour de meilleurs résultats, ajoute : ${tips.join(' • ')}.` : '';

  if (!vision && !lensMatches && !trace && !sauce) {
    await sendReply(jid, `🤔 Xlens : aucun moteur n’a pu analyser cette image pour le moment.\n${hint}`.trim(), message);
    return;
  }

  // Les raisons des pannes ne sont montrées qu'au créateur
  const problems = isOwnerMessage(message) ? failed : [];
  await sendReply(jid, buildLensReply({ vision, lensMatches, lensWork, trace, sauce, question, engines, hint, problems }), message);
}

// --- Xvoix : voix féminine naturelle (style fille d'animé), pauses entre les phrases, chant léger
// Voix neuronale Microsoft (paquet npm « msedge-tts »). S'il n'est pas installé, repli sur la voix Google.
// Réglages possibles dans les variables : VOICE_NAME, VOICE_PITCH_HZ (défaut 10), VOICE_RATE_PCT (défaut 4)
const voiceReplyChats = new Set();

function envNumber(value, fallback) {
  const raw = cleanEnv(value);
  const n = Number(raw);
  return raw && Number.isFinite(n) ? n : fallback;
}

// Voix d'assistante posée et mature : Denise (claire et sûre d'elle), un peu plus lente, sans aigu forcé
const VOICE_CONFIG = {
  names: [
    cleanEnv(process.env.VOICE_NAME),
    'fr-FR-DeniseNeural',
    'fr-FR-VivienneMultilingualNeural',
    'fr-FR-EloiseNeural'
  ].filter(Boolean),
  pitch: envNumber(process.env.VOICE_PITCH_HZ, -3),
  rate: envNumber(process.env.VOICE_RATE_PCT, -3),
  maxChars: 650,
  maxSegments: 8
};

// Mots d'animé mal lus par une voix française (écriture phonétique pour la synthèse uniquement)
const VOICE_PRONUNCIATIONS = [
  [/\bkay\s*[≈=~\-]*\s*den\b/gi, 'Kéïdeune'],
  [/\bbankai\b/gi, 'bankaï'],
  [/\bshikai\b/gi, 'chikaï'],
  [/\bkamehameha\b/gi, 'kaméhaméha'],
  [/\bsugoi\b/gi, 'sougoï'],
  [/\bsenpai\b/gi, 'senpaï'],
  [/\bkawaii\b/gi, 'kawaï'],
  [/\bonii[- ]?chan\b/gi, 'onii tchan'],
  [/\bnaruto\b/gi, 'naroutô'],
  [/\bsasuke\b/gi, 'sassouké'],
  [/\bhokage\b/gi, 'hokagué'],
  [/\bnyaa+\b/gi, 'niaa'],
  [/\bnya+n?\b/gi, 'niaa'],
  [/\bsitri[- ]?nel\b/gi, 'Sitri Nel']
];

function prepareSpeechText(text) {
  let out = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/𖤍.*?𖤍/g, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, ' ')
    .replace(/[*_`#•◈✦┃╭╮╰╯━─│├└♪♫]/g, ' ');

  // Les noms sont corrigés AVANT de retirer les symboles (« KAY≈DEN » -> « Kéïdeune »)
  for (const [pattern, spoken] of VOICE_PRONUNCIATIONS) out = out.replace(pattern, spoken);
  return out.replace(/[~≈]+/g, ' ').replace(/[ \t]+/g, ' ').trim();
}

// Allonge la dernière voyelle d'un mot (« lumière » -> « lumièèère ») pour imiter une note tenue
function elongateWord(word, times = 3) {
  const clean = word.replace(/[~]+$/, '');
  const match = clean.match(/^(.*[aeiouyàâäéèêëîïôöùûü])([^aeiouyàâäéèêëîïôöùûü]*)$/i);
  if (!match) return clean;
  const body = match[1];
  const vowel = body.slice(-1);
  return body + vowel.repeat(times - 1) + match[2];
}

function buildSingSegments(text) {
  const lines = String(text || '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, ' ')
    .split(/\n+|♪|♫/)
    .map(l => l.replace(/[*_`#•◈✦]/g, ' ').replace(/[ \t]+/g, ' ').trim())
    .filter(l => l.length > 1)
    .slice(0, 6);

  const pitches = [12, 5, 15, 3, 13, 6];
  return lines.map((line, i) => {
    const words = line.split(' ');
    const last = words.length - 1;
    const sung = words
      .map((w, idx) => (/~+$/.test(w) ? elongateWord(w, 4) : idx === last ? elongateWord(w, 3) : w))
      .join(' ')
      .replace(/~+/g, ' ');
    return { text: sung, pause: 320, pitch: VOICE_CONFIG.pitch + pitches[i % pitches.length], rate: -14 };
  });
}

function splitSpeechSegments(text, { sing = false } = {}) {
  if (sing) return { segments: buildSingSegments(text), truncated: false };

  const clean = prepareSpeechText(text);
  if (!clean) return { segments: [], truncated: false };

  const sentences = (clean.match(/[^.!?…\n]+(?:[.!?…]+|\n|$)/g) || [clean]).map(x => x.trim()).filter(Boolean);
  const pieces = [];

  for (const sentence of sentences) {
    if (sentence.length <= 130) {
      pieces.push(sentence);
      continue;
    }
    // Phrase longue : on coupe aux virgules pour respirer
    let current = '';
    for (const part of sentence.split(/(?<=[,;:])\s+/)) {
      if ((current + ' ' + part).trim().length > 120 && current) {
        pieces.push(current.trim());
        current = part;
      } else {
        current = (current + ' ' + part).trim();
      }
    }
    if (current) pieces.push(current.trim());
  }

  // Très courtes phrases ("Oui.") rattachées à la suivante pour ne pas hacher la voix
  const merged = [];
  for (const piece of pieces) {
    const prev = merged[merged.length - 1];
    if (prev && prev.length < 12 && !/[!?]$/.test(prev)) merged[merged.length - 1] = `${prev} ${piece}`;
    else merged.push(piece);
  }

  const segments = [];
  let chars = 0;
  let truncated = false;

  for (const piece of merged) {
    if (segments.length >= VOICE_CONFIG.maxSegments || chars + piece.length > VOICE_CONFIG.maxChars) {
      truncated = true;
      break;
    }
    chars += piece.length;

    const end = piece.slice(-1);
    let pause = 420;
    let pitch = VOICE_CONFIG.pitch;
    let rate = VOICE_CONFIG.rate;
    if (end === '.') pause = 540;
    else if (end === '!') {
      pause = 460;
      pitch += 2;
      rate += 2;
    } else if (end === '?') {
      pause = 500;
      pitch += 2;
    } else if (end === '…' || /\.{3}$/.test(piece)) {
      pause = 720;
      rate -= 6;
    } else if (/[,;:]$/.test(piece)) pause = 270;

    segments.push({ text: piece, pause, pitch, rate });
  }

  if (truncated && segments.length) {
    segments[segments.length - 1].pause = 450;
    segments.push({ text: 'Je te laisse lire la suite.', pause: 0, pitch: VOICE_CONFIG.pitch, rate: VOICE_CONFIG.rate });
  } else if (segments.length) {
    segments[segments.length - 1].pause = 0;
  }

  return { segments, truncated };
}

async function readAudioStream(result) {
  const stream = result?.audioStream || result;
  return new Promise((resolve, reject) => {
    const chunks = [];
    const timer = setTimeout(() => reject(new Error('Voix Edge : délai dépassé')), 20000);
    stream.on('data', chunk => chunks.push(Buffer.from(chunk)));
    stream.on('end', () => {
      clearTimeout(timer);
      resolve(Buffer.concat(chunks));
    });
    stream.on('error', error => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

let edgeTtsUnavailable = false;
let lastVoiceEngine = 'aucun vocal envoyé depuis le démarrage';

async function synthesizeEdgeSegment(text, prosody) {
  if (edgeTtsUnavailable) return null;

  let mod;
  try {
    mod = await import('msedge-tts');
  } catch {
    edgeTtsUnavailable = true;
    logger.warn('Xvoix : paquet msedge-tts absent, voix Google de repli. Installe-le avec : npm install msedge-tts');
    return null;
  }

  const { MsEdgeTTS, OUTPUT_FORMAT } = mod;
  for (const voice of VOICE_CONFIG.names) {
    try {
      const tts = new MsEdgeTTS();
      await tts.setMetadata(voice, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
      const result = await tts.toStream(text, prosody);
      const audio = await readAudioStream(result);
      try {
        tts.close?.();
      } catch {}
      if (audio && audio.length > 500) {
        lastVoiceEngine = `voix neuronale Microsoft (${voice})`;
        return audio;
      }
    } catch (error) {
      logger.warn({ error: error?.message, voice }, 'Xvoix : voix Edge indisponible, essai suivant.');
    }
  }
  return null;
}

async function synthesizeSegment(segment) {
  const signed = n => `${n >= 0 ? '+' : ''}${Math.round(n)}`;
  const edge = await synthesizeEdgeSegment(segment.text, {
    rate: `${signed(segment.rate)}%`,
    pitch: `${signed(segment.pitch)}Hz`
  });
  if (edge) return edge;

  // Repli : voix Google (moins naturelle)
  lastVoiceEngine = edgeTtsUnavailable
    ? 'voix Google de repli (le paquet msedge-tts n’est pas installé)'
    : 'voix Google de repli (voix Microsoft indisponible)';
  const url = `https://translate.google.com/translate_tts?ie=UTF-8&q=${encodeURIComponent(segment.text.slice(0, 190))}&tl=fr&client=tw-ob`;
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
    timeout: 15000
  });
  return Buffer.from(res.data);
}

// Assemble les segments avec des silences naturels et encode en note vocale WhatsApp (OGG/Opus)
async function assembleVoiceNote(parts, options = {}) {
  const { execFile } = await import('child_process');
  const { promisify } = await import('util');
  const run = promisify(execFile);

  let ffmpegBin = 'ffmpeg';
  try {
    const ffmpegStatic = await import('ffmpeg-static');
    if (ffmpegStatic.default) ffmpegBin = ffmpegStatic.default;
  } catch {}

  const stamp = `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const inPaths = parts.map((_, i) => path.join(os.tmpdir(), `xvoix_${stamp}_${i}.mp3`));
  const outPath = path.join(os.tmpdir(), `xvoix_${stamp}.ogg`);

  try {
    await Promise.all(parts.map((p, i) => fs.promises.writeFile(inPaths[i], p.buffer)));

    const filters = parts
      .map(
        (p, i) =>
          `[${i}:a]aresample=24000,aformat=channel_layouts=mono,apad=pad_dur=${(Math.max(0, p.pauseMs) / 1000).toFixed(2)}[a${i}]`
      )
      .join(';');
    const fx = options.light
      ? 'loudnorm=I=-16:TP=-1.5:LRA=11,aresample=24000'
      : cleanEnv(process.env.VOICE_FX) === '0'
        ? 'anull'
        : 'highpass=f=70,equalizer=f=170:t=q:w=1.2:g=4,equalizer=f=3000:t=q:w=1:g=1.5,acompressor=threshold=-20dB:ratio=3:attack=5:release=80:makeup=2,loudnorm=I=-14:TP=-1.5:LRA=9,aresample=24000';
    const concat = `${parts.map((_, i) => `[a${i}]`).join('')}concat=n=${parts.length}:v=0:a=1[cat];[cat]${fx}[out]`;

    await run(
      ffmpegBin,
      [
        '-y',
        ...inPaths.flatMap(p => ['-i', p]),
        '-filter_complex',
        `${filters};${concat}`,
        '-map',
        '[out]',
        '-c:a',
        'libopus',
        '-b:a',
        '48k',
        '-vbr',
        'on',
        '-application',
        'voip',
        outPath
      ],
      { timeout: 40000 }
    );

    const ogg = await fs.promises.readFile(outPath);
    return ogg.length ? ogg : null;
  } finally {
    for (const p of [...inPaths, outPath]) fs.promises.unlink(p).catch(() => {});
  }
}

// Réaction discrète (emoji) sous un message
async function reactToMessage(jid, message, emoji) {
  try {
    await sock.sendMessage(jid, { react: { text: emoji, key: message.key } });
    return true;
  } catch (error) {
    logger.warn({ error: error?.message }, 'Réaction impossible.');
    return false;
  }
}

// --- Notes vocales : Sitri-Nel écoute (transcription) puis répond en vocal
// Elle répond UNIQUEMENT : dans ta conversation avec toi-même, à tes vocaux envoyés en privé au bot,
// et aux vocaux envoyés EN RÉPONSE à l'un de ses messages. Les autres vocaux ne sont jamais écoutés.

const botSentMessageIds = new Map();

function rememberBotSentId(id) {
  if (!id) return;
  botSentMessageIds.set(id, Date.now());
  if (botSentMessageIds.size > 1000) {
    const oldest = [...botSentMessageIds.keys()].slice(0, 300);
    for (const key of oldest) botSentMessageIds.delete(key);
  }
}

function isSelfChat(jid) {
  const n = normalizeJid(jid);
  return Boolean(n && ((botJid && n === normalizeJid(botJid)) || (botLid && n === normalizeJid(botLid))));
}

async function transcribeWithGroq(buffer, mime) {
  const models = [...new Set([cleanEnv(process.env.GROQ_STT_MODEL), 'whisper-large-v3-turbo', 'whisper-large-v3'])].filter(Boolean);
  let lastError = null;

  for (const model of models) {
    try {
      const form = new FormData();
      form.append('file', new Blob([buffer], { type: mime }), 'voice.ogg');
      form.append('model', model);
      form.append('language', cleanEnv(process.env.STT_LANGUAGE) || 'fr');
      form.append('response_format', 'json');
      form.append('temperature', '0');

      const res = await fetch(`${GROQ_BASE}/audio/transcriptions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${CONFIG.groqKey}` },
        body: form,
        signal: AbortSignal.timeout(40000)
      });
      if (!res.ok) {
        const error = new Error(`Groq STT ${res.status}`);
        error.response = { status: res.status, data: await res.json().catch(() => null) };
        throw error;
      }
      const data = await res.json();
      return String(data?.text || '').trim();
    } catch (error) {
      lastError = error;
      if ([401, 403].includes(error?.response?.status)) break;
    }
  }
  throw lastError || new Error('Groq : transcription impossible.');
}

async function transcribeWithGemini(buffer, mime) {
  const text = await geminiGenerate(
    [
      {
        text: 'Transcris fidèlement ce message vocal (en français ou dans la langue parlée). Réponds uniquement par la transcription, sans commentaire ni guillemets.'
      },
      { inline_data: { mime_type: String(mime).split(';')[0] || 'audio/ogg', data: buffer.toString('base64') } }
    ],
    { json: false, maxTokens: 800, timeout: 45000 }
  );
  return text.trim();
}

async function transcribeWithElevenLabs(buffer, mime) {
  const form = new FormData();
  form.append('file', new Blob([buffer], { type: mime }), 'voice.ogg');
  form.append('model_id', 'scribe_v1');

  const res = await fetch('https://api.elevenlabs.io/v1/speech-to-text', {
    method: 'POST',
    headers: { 'xi-api-key': ELEVEN_CONFIG.key },
    body: form,
    signal: AbortSignal.timeout(45000)
  });
  if (!res.ok) {
    const error = new Error(`ElevenLabs STT ${res.status}`);
    error.response = { status: res.status, data: await res.json().catch(() => null) };
    throw error;
  }
  const data = await res.json();
  return String(data?.text || '').trim();
}

// Groq (Whisper), puis Gemini, puis ElevenLabs : le premier qui répond gagne
async function transcribeVoiceNote(buffer, mime = 'audio/ogg') {
  const engines = [];
  if (CONFIG.groqKey) engines.push(['Groq', () => transcribeWithGroq(buffer, mime)]);
  if (CONFIG.geminiKey) engines.push(['Gemini', () => transcribeWithGemini(buffer, mime)]);
  if (elevenLabsConfigured()) engines.push(['ElevenLabs', () => transcribeWithElevenLabs(buffer, mime)]);
  if (!engines.length) throw new Error('Aucune clé de transcription (GROQ_API_KEY, GEMINI_API_KEY ou ELEVENLABS_API_KEY).');

  const errors = [];
  for (const [name, run] of engines) {
    try {
      const text = await run();
      if (text) return text;
    } catch (error) {
      errors.push(`${name} : ${describeApiError(error).slice(0, 90)}`);
    }
  }
  // Aucun moteur n'a planté mais rien n'a été entendu (silence, bruit) : transcription vide
  if (!errors.length) return '';
  throw new Error(errors.join(' | '));
}

// Répond à ce qui a été dit, toujours en vocal
async function answerVoiceNote(jid, message, sender, prompt) {
  const live = await tryAnswerClockOrWeather(prompt).catch(() => null);
  if (live) {
    await sendVoiceReply(jid, live, message);
    return;
  }

  const intent = detectVoiceIntent(prompt);
  if (intent) {
    await handleVoiceIntent(jid, message, sender, prompt, intent);
    return;
  }

  const rawReply = await askGroq(
    `${prompt}\n\n(Réponds comme à l'oral : 1 à 4 phrases courtes et naturelles, sans liste, sans markdown.)`,
    jid,
    { senderJid: sender, pushName: message?.pushName || '' }
  );
  await sendVoiceReply(jid, rawReply, message);
}

const voiceNoteCooldowns = new Map();

// Retourne true si le message était une note vocale gérée (ou volontairement ignorée)
async function handleVoiceNote(jid, message) {
  const audio = unwrapContent(message)?.audioMessage;
  if (!audio) return false;

  // Les vocaux envoyés par le bot lui-même ne sont jamais traités (sinon boucle infinie)
  if (message.key?.id && botSentMessageIds.has(message.key.id)) return true;
  if (isBotSleeping || !audio.ptt) return false;

  const fromMe = Boolean(message.key?.fromMe);
  const sender = getMessageSender(message);
  const inSelfChat = fromMe && isSelfChat(jid);
  const ownerInPrivate = !isGroupJid(jid) && !fromMe && isOwnerMessage(message);
  const replyToBot = isReplyToBotMessage(message);

  if (!(inSelfChat || ownerInPrivate || replyToBot)) return false;
  if (replyToBot && isGroupJid(jid) && !(await canUseOrdinaryGroupCommand(jid, sender))) return false;

  const last = voiceNoteCooldowns.get(sender) || 0;
  if (Date.now() - last < 6000) return true;
  voiceNoteCooldowns.set(sender, Date.now());

  if (Number(audio.seconds) > 60) {
    await sendReply(jid, '🎧 Ton vocal est trop long : 60 secondes maximum.', message);
    return true;
  }

  reactToMessage(jid, message, '👂').catch(() => {});

  let transcript = '';
  try {
    const buffer = await Baileys.downloadMediaMessage(message, 'buffer', {}, {
      logger: baileysLogger,
      reuploadRequest: sock.updateMediaMessage
    });
    if (!buffer?.length) throw new Error('Vocal vide.');
    transcript = await transcribeVoiceNote(buffer, audio.mimetype || 'audio/ogg');
  } catch (error) {
    logger.warn({ error: describeApiError(error) }, 'Note vocale : transcription impossible.');
    const why = isOwnerMessage(message) ? `\n_Détail : ${describeApiError(error)}_` : '';
    await sendReply(jid, `🎧 Je n’arrive pas à écouter ce vocal pour le moment.${why}`, message);
    return true;
  }

  if (!transcript) {
    await sendReply(jid, '🎧 Je n’ai rien compris, tu peux répéter ?', message);
    return true;
  }

  const prompt = transcript.replace(/^\s*(?:hey\s+|dis\s+)?sitri[\s-]*nel[\s,:.!?-]*/i, '').trim() || transcript;
  logger.info({ jid, chars: transcript.length }, 'Note vocale transcrite.');

  try {
    await answerVoiceNote(jid, message, sender, prompt);
  } catch (error) {
    logger.warn({ error: describeApiError(error) }, 'Note vocale : réponse impossible.');
    await sendReply(jid, '🎧 J’ai bien écouté, mais je n’arrive pas à répondre pour le moment.', message);
  }
  return true;
}

// --- ElevenLabs : la voix personnelle de Sitri-Nel (variables ELEVENLABS_API_KEY et ELEVENLABS_VOICE_ID)
// Utilisée pour TOUS les vocaux (Xvoix, mode vocal, chant, miaulements, imitations). Si ElevenLabs échoue
// (crédits épuisés, clé refusée...), le bot retombe automatiquement sur la voix Microsoft.
const ELEVEN_CONFIG = {
  get key() {
    return cleanEnv(process.env.ELEVENLABS_API_KEY);
  },
  get voiceId() {
    return cleanEnv(process.env.ELEVENLABS_VOICE_ID);
  },
  get model() {
    return cleanEnv(process.env.ELEVENLABS_MODEL) || 'eleven_multilingual_v2';
  },
  get maxChars() {
    return envNumber(process.env.ELEVENLABS_MAX_CHARS, 500); // économise tes crédits : 1 crédit par caractère
  },
  get stability() {
    return envNumber(process.env.ELEVENLABS_STABILITY, 0.45);
  },
  get style() {
    return envNumber(process.env.ELEVENLABS_STYLE, 0.3);
  }
};

let elevenDisabledUntil = 0;
let elevenCharsUsed = 0;
let elevenLastError = '';

function elevenLabsConfigured() {
  return Boolean(ELEVEN_CONFIG.key && ELEVEN_CONFIG.voiceId);
}

function elevenLabsAvailable() {
  return elevenLabsConfigured() && Date.now() >= elevenDisabledUntil;
}

// Texte envoyé à ElevenLabs (nettoyé, coupé en fin de phrase si trop long)
function elevenSpeechText(text, { sing = false } = {}) {
  const speech = (sing ? buildSingSegments(text).map(seg => seg.text).join(' ...\n') : prepareSpeechText(text)).trim();
  if (!speech) return { speech: '', truncated: false };

  const max = ELEVEN_CONFIG.maxChars;
  if (speech.length <= max) return { speech, truncated: false };

  const slice = speech.slice(0, max);
  const cut = Math.max(slice.lastIndexOf('. '), slice.lastIndexOf('! '), slice.lastIndexOf('? '), slice.lastIndexOf('…'), slice.lastIndexOf('\n'));
  const body = (cut > max * 0.5 ? slice.slice(0, cut + 1) : slice).trim();
  return { speech: `${body} Je te laisse lire la suite.`, truncated: true };
}

async function synthesizeElevenLabs(speech, { sing = false } = {}) {
  const model = ELEVEN_CONFIG.model;
  const voice_settings = /v3/i.test(model)
    ? { stability: 0.5 }
    : {
        stability: sing ? Math.min(0.35, ELEVEN_CONFIG.stability) : ELEVEN_CONFIG.stability,
        similarity_boost: 0.8,
        style: sing ? Math.max(0.55, ELEVEN_CONFIG.style) : ELEVEN_CONFIG.style,
        use_speaker_boost: true
      };

  const res = await axios.post(
    `https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(ELEVEN_CONFIG.voiceId)}`,
    { text: speech, model_id: model, voice_settings },
    {
      params: { output_format: 'mp3_44100_128' },
      headers: { 'xi-api-key': ELEVEN_CONFIG.key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      responseType: 'arraybuffer',
      timeout: 45000
    }
  );

  const audio = Buffer.from(res.data);
  if (audio.length < 500) throw new Error('ElevenLabs : audio vide.');
  elevenCharsUsed += speech.length;
  return audio;
}

function handleElevenError(error) {
  const status = error?.response?.status;
  const detail = describeApiError(error);
  elevenLastError = detail;
  logger.warn({ detail }, 'ElevenLabs indisponible, voix Microsoft utilisée.');

  // Clé refusée ou crédits épuisés : pause de 6 h ; voix introuvable ou requête refusée : pause de 30 min
  if (status === 401 || status === 402 || /quota|credit/i.test(detail)) elevenDisabledUntil = Date.now() + 6 * 3600 * 1000;
  else if (status === 400 || status === 404 || status === 422) elevenDisabledUntil = Date.now() + 30 * 60 * 1000;
}

// --- Bruitages réalistes (miaulement, aboiement...) générés par ElevenLabs, puis gardés en mémoire
// Chaque son n'est généré qu'une fois (quelques variantes par animal) puis rejoué : les crédits ne sont dépensés qu'au départ.
const SFX_LIBRARY = {
  ronron: {
    words: /ronron/,
    duration: 4,
    prompts: ['A domestic cat purring softly, close-up, realistic, no background noise', 'A cat purring contentedly, realistic, quiet room']
  },
  chat: {
    words: /miaul|miaou|chaton|\bchats?\b|\bminou/,
    duration: 3,
    prompts: [
      'A domestic cat meowing, close-up, clear and realistic, no background noise',
      'A cat giving a long drawn-out meow, realistic, quiet room',
      'A kitten meowing softly, realistic, close-up'
    ]
  },
  chien: {
    words: /aboi|aboy|wouf|\bchiens?\b|chiot/,
    duration: 3,
    prompts: ['A dog barking three times, realistic, outdoors, clear', 'A small dog barking excitedly, realistic, close-up', 'A big dog barking deeply, realistic']
  },
  loup: {
    words: /\bloups?\b|hurle|hurlement/,
    duration: 5,
    prompts: ['A wolf howling at night, realistic, long howl, echo in the distance', 'A lone wolf howling, realistic, nature ambience']
  },
  lion: {
    words: /rugi|\blions?\b|tigre/,
    duration: 4,
    prompts: ['A lion roaring loudly, realistic, savanna', 'A big cat growling and roaring, realistic, close-up']
  },
  coq: {
    words: /cocorico|\bcoqs?\b/,
    duration: 3,
    prompts: ['A rooster crowing at dawn, realistic, farm ambience', 'A rooster crowing loudly, realistic, close-up']
  },
  vache: {
    words: /meugl|beugl|\bvaches?\b/,
    duration: 3,
    prompts: ['A cow mooing, realistic, farm field', 'A cow mooing loudly, realistic, close-up']
  },
  cheval: {
    words: /henni|\bchevaux?\b|\bcheval\b/,
    duration: 3,
    prompts: ['A horse neighing, realistic, stable', 'A horse whinnying loudly, realistic, outdoors']
  },
  mouton: {
    words: /mouton|brebis|\bchevre/,
    duration: 3,
    prompts: ['A sheep bleating, realistic, meadow', 'A goat bleating, realistic, farm']
  },
  canard: {
    words: /canard|coin coin/,
    duration: 3,
    prompts: ['A duck quacking, realistic, pond', 'Several ducks quacking, realistic, lake shore']
  },
  cochon: {
    words: /grogn|cochon|\bporcs?\b/,
    duration: 3,
    prompts: ['A pig grunting and squealing, realistic, farm', 'A pig oinking, realistic, close-up']
  },
  oiseau: {
    words: /gazouill|oiseau|piaf/,
    duration: 4,
    prompts: ['Birds singing in a forest at morning, realistic, cheerful', 'A small bird chirping, realistic, close-up']
  },
  grenouille: {
    words: /coasse|grenouille|crapaud/,
    duration: 4,
    prompts: ['A frog croaking near a pond at night, realistic', 'Several frogs croaking in a swamp, realistic']
  },
  elephant: {
    words: /barri|elephant/,
    duration: 4,
    prompts: ['An elephant trumpeting loudly, realistic, savanna', 'An elephant trumpeting, realistic, close-up']
  },
  applaudissements: {
    words: /applaudi|bravo/,
    duration: 4,
    prompts: ['A crowd applauding enthusiastically, realistic, theater', 'Light applause from a small audience, realistic']
  }
};

function detectSfxKind(text) {
  const t = normalizeLoose(text);
  if (!t) return null;
  for (const [kind, def] of Object.entries(SFX_LIBRARY)) {
    if (def.words.test(t)) return kind;
  }
  return null;
}

async function generateSoundEffect(prompt, duration = 3) {
  const res = await axios.post(
    'https://api.elevenlabs.io/v1/sound-generation',
    { text: prompt, duration_seconds: duration, prompt_influence: 0.6, model_id: 'eleven_text_to_sound_v2' },
    {
      params: { output_format: 'mp3_44100_128' },
      headers: { 'xi-api-key': ELEVEN_CONFIG.key, 'Content-Type': 'application/json', Accept: 'audio/mpeg' },
      responseType: 'arraybuffer',
      timeout: 60000
    }
  );
  const audio = Buffer.from(res.data);
  if (audio.length < 500) throw new Error('ElevenLabs : son vide.');
  return audio;
}

// Renvoie un son du cache, ou en génère un nouveau tant que le nombre de variantes voulu n'est pas atteint
async function getSoundEffect(kind) {
  const def = SFX_LIBRARY[kind];
  const maxVariants = Math.max(1, Math.min(def.prompts.length, envNumber(process.env.ELEVENLABS_SFX_VARIANTS, 2)));

  let cached = [];
  try {
    const res = await executeDbWithRetry({ sql: 'SELECT variant, audio FROM sfx_cache WHERE kind = ?', args: [kind] });
    cached = (res.rows || []).map(r => ({ variant: Number(r.variant), audio: Buffer.from(String(r.audio), 'base64') }));
  } catch (error) {
    logger.warn({ error: error?.message }, 'Bruitages : lecture du cache impossible.');
  }

  if (cached.length >= maxVariants) return cached[Math.floor(Math.random() * cached.length)].audio;

  const used = new Set(cached.map(c => c.variant));
  let variant = 0;
  while (used.has(variant)) variant++;

  const audio = await generateSoundEffect(def.prompts[variant % def.prompts.length], def.duration);
  try {
    await executeDbWithRetry({
      sql: 'INSERT OR REPLACE INTO sfx_cache (kind, variant, audio, created_at) VALUES (?, ?, ?, ?)',
      args: [kind, variant, audio.toString('base64'), Date.now()]
    });
  } catch (error) {
    logger.warn({ error: error?.message }, 'Bruitages : enregistrement dans le cache impossible.');
  }
  return audio;
}

// Envoie un vrai bruitage si la demande en contient un (miaou, chien, loup...) ; sinon renvoie false
async function trySendSoundEffect(jid, message, prompt) {
  const kind = detectSfxKind(prompt);
  if (!kind || !elevenLabsAvailable()) return false;
  if (await isAudioOff(jid)) return false; // Xaud off : pas de bruitage vocal

  try {
    await sock?.sendPresenceUpdate('recording', jid).catch(() => {});
    const mp3 = await getSoundEffect(kind);
    const note = await assembleVoiceNote([{ buffer: mp3, pauseMs: 0 }], { light: true });
    if (!note) return false;
    await sock.sendMessage(jid, { audio: note, mimetype: 'audio/ogg; codecs=opus', ptt: true }, message ? { quoted: message } : {});
    return true;
  } catch (error) {
    handleElevenError(error);
    return false;
  }
}

async function sendVoiceReply(jid, text, quoted = null, options = {}) {
  // Xaud off : aucun vocal dans cette conversation, la réponse part en texte
  if (await isAudioOff(jid)) {
    if (String(text || '').trim()) await sendReply(jid, String(text), quoted);
    return;
  }

  try {
    await sock?.sendPresenceUpdate('recording', jid).catch(() => {});
  } catch {}

  try {
    // 1) ElevenLabs (voix personnelle de Sitri-Nel)
    if (elevenLabsAvailable()) {
      try {
        const { speech, truncated: elevenCut } = elevenSpeechText(text, { sing: Boolean(options.sing) });
        if (speech) {
          const mp3 = await synthesizeElevenLabs(speech, { sing: Boolean(options.sing) });
          const note = await assembleVoiceNote([{ buffer: mp3, pauseMs: 0 }], { light: true });
          if (note) {
            lastVoiceEngine = `ElevenLabs (voix ${ELEVEN_CONFIG.voiceId.slice(0, 6)}…)`;
            await sock.sendMessage(
              jid,
              { audio: note, mimetype: 'audio/ogg; codecs=opus', ptt: true },
              quoted ? { quoted } : {}
            );
            if (elevenCut && options.fullTextIfCut) await sendReply(jid, text, quoted);
            return;
          }
        }
      } catch (error) {
        handleElevenError(error);
      }
    }

    // 2) Repli : voix Microsoft (puis Google)
    const { segments, truncated } = splitSpeechSegments(text, { sing: Boolean(options.sing) });
    if (!segments.length) return sendReply(jid, text, quoted);

    const parts = new Array(segments.length);
    for (let i = 0; i < segments.length; i += 3) {
      const slice = segments.slice(i, i + 3);
      const buffers = await Promise.all(slice.map(seg => synthesizeSegment(seg)));
      buffers.forEach((buffer, k) => {
        parts[i + k] = { buffer, pauseMs: segments[i + k].pause };
      });
    }

    const ogg = await assembleVoiceNote(parts);
    if (!ogg) throw new Error('Encodage audio impossible.');

    await sock.sendMessage(
      jid,
      { audio: ogg, mimetype: 'audio/ogg; codecs=opus', ptt: true },
      quoted ? { quoted } : {}
    );

    // Réponse longue lue en partie : le texte complet suit
    if (truncated && options.fullTextIfCut) await sendReply(jid, text, quoted);
  } catch (error) {
    logger.warn({ error: error?.message }, 'Xvoix : synthèse vocale échouée, repli texte.');
    await sendReply(jid, text, quoted);
  }
}

// Demandes que Sitri-Nel exécute d'elle-même, en vocal : chanter, imiter, dire ou crier quelque chose
function detectVoiceIntent(text) {
  const t = normalizeLoose(text);
  if (!t) return null;
  if (/\b(chante|chantes|chanter|chantez|fredonne|fredonnes|fredonner)\b/.test(t)) return 'sing';
  if (/\b(miaule|miaules|miauler|miaou|aboie|aboies|aboyer|ronronne|ronronner|hurle|hurler|imite|imites|imiter|imitation)\b/.test(t)) {
    return 'imitate';
  }
  if (
    /^(dis|dire|prononce|prononcer|crie|crier|parle)\b/.test(t) ||
    /\b(en vocal|note vocale|message vocal|a voix haute|avec ta voix|en audio)\b/.test(t)
  ) {
    return 'say';
  }
  return null;
}

async function handleVoiceIntent(jid, message, sender, prompt, intent) {
  // Miaulement, aboiement, hurlement... : vrai bruitage (ElevenLabs) quand il est disponible
  if (intent === 'imitate' && (await trySendSoundEffect(jid, message, prompt))) return;

  const instructions = {
    sing:
      `On te demande : « ${prompt} ». Chante-lui pour de vrai, en personnage : 2 à 4 courtes lignes, une par ligne, sans guillemets, avec des ~ pour allonger les notes. ` +
      `Ne recopie JAMAIS les paroles d'une chanson existante (même un couplet) : écris des paroles ORIGINALES dans l'ambiance de la chanson demandée, ou chante une comptine du domaine public. ` +
      `Ne dis pas que tu ne peux pas chanter, ne te justifie pas, ne commente pas : donne seulement les lignes à chanter.`,
    imitate:
      `On te demande : « ${prompt} ». Fais-le tout de suite, en personnage, comme une fille joueuse et expressive : écris EXACTEMENT ce que tu dis à voix haute ` +
      `(onomatopées écrites comme « miaou ! », cris, bruits), 1 à 3 phrases courtes, sans commentaire ni explication, sans dire que tu es une IA ou que tu ne peux pas.`,
    say:
      `On te demande : « ${prompt} ». Réponds comme si tu parlais à voix haute : naturel, expressif, 1 à 4 phrases courtes, sans markdown. ` +
      `Si on te demande de dire ou de crier un mot ou une phrase précise (par exemple « Bankai »), dis-la exactement, avec du ton, sans commentaire ni justification.`
  }[intent];

  let reply = '';
  try {
    reply = await askGroq(instructions, jid, { senderJid: sender, pushName: message?.pushName || '' });
  } catch (error) {
    logger.warn({ error: error?.message }, 'Xvoix : réponse vocale impossible, repli texte.');
    await handleAICommand(jid, message, sender, 'chat', prompt);
    return;
  }

  await sendVoiceReply(jid, reply, message, { sing: intent === 'sing', fullTextIfCut: intent === 'say' });
}

async function handleAICommand(jid, message, sender, command, args) {
  if (!['chat', 'ai', 'ia', 'ask', 'cerveau', 'anime', 'police'].includes(command)) {
    return false;
  }

  if (command === 'chat') {
    const toggle = String(args || '').trim().toLowerCase();
    if (toggle === 'on' || toggle === 'off') {
      if (isGroupJid(jid)) {
        let metadata;
        try {
          metadata = await getGroupMetadata(jid);
        } catch {
          metadata = null;
        }
        const canToggle = isOwner(sender) || (metadata && isParticipantAdmin(metadata, sender));
        if (!canToggle) {
          await sendReply(jid, '⛔ Seuls le propriétaire et les administrateurs peuvent changer le mode Xchat dans ce groupe.', message);
          return true;
        }
      }

      const enabled = toggle === 'on';
      await setChatMode(jid, enabled);

      await sendReply(
        jid,
        enabled
          ? `💬 𝗠𝗢𝗗𝗘 𝗖𝗛𝗔𝗧 𝗔𝗖𝗧𝗜𝗩𝗘́ (𝗢𝗡)\nTu peux maintenant me parler en répondant directement à l'un de mes messages sans mettre X devant.`
          : `🔇 𝗠𝗢𝗗𝗘 𝗖𝗛𝗔𝗧 𝗗𝗘́𝗦𝗔𝗖𝗧𝗜𝗩𝗘́ (𝗢𝗙𝗙)\nJe répondrai uniquement si tu m'appelles par "Sitri-Nel" ou avec une commande commençant par X.`,
        message
      );
      return true;
    }
  }

  if (!args) {
    await sendReply(
      jid,
      `✧ Que souhaites-tu me demander ?\n\nExemples :\n• X${command} Explique-moi les trous noirs\n• Xchat on / Xchat off\n\n${SIGNATURE}`,
      message
    );
    return true;
  }

  if (command === 'chat' || command === 'ai' || command === 'ia') {
    try {
      const live = await tryAnswerClockOrWeather(args);
      if (live) {
        await sendReply(jid, live, message);
        return true;
      }
    } catch (error) {
      logger.warn({ error: error?.message }, 'Horloge/météo : erreur.');
    }
  }

  if (!CONFIG.groqKey) {
    await sendReply(
      jid,
      moduleMessage(
        '⌬ 𝗠𝗢𝗗𝗨𝗟𝗘 𝗘𝗡 𝗣𝗥𝗘́𝗣𝗔𝗥𝗔𝗧𝗜𝗢𝗡',
        'Ajoute GROQ_API_KEY dans les variables Railway pour activer le cerveau du bot.'
      ),
      message
    );
    return true;
  }

  let prompt = args;
  let maxTokens = 1200;

  if (command === 'anime') {
    prompt = `En tant qu'encyclopédie vivante des animés et mangas, donne une réponse 100% exacte, vérifiée, claire et structurée (sans blabla introductif inutile) à cette question :\n\n${args}`;
    maxTokens = 1800;
  }

  if (command === 'police') {
    prompt = `Réponds de manière concise, exacte et structurée sur les lois et démarches générales (en précisant que les règles varient selon le pays) :\n\n${args}`;
  }

  try {
    await sock?.sendPresenceUpdate('composing', jid);
  } catch {
    // Sans importance.
  }

  let answer;

  try {
    if (command === 'ai' || command === 'ia') {
      answer = await askXaiWithSerpApi(prompt, jid, {
        useHistory: true,
        senderJid: sender,
        pushName: message?.pushName || '',
        factQuery: args,
        maxTokens
      });
    } else {
      answer = await askAI(prompt, jid, {
        useHistory: true,
        senderJid: sender,
        pushName: message?.pushName || '',
        factQuery: args,
        maxTokens
      });
    }
  } catch (error) {
    const failures = error?.failures?.length ? error.failures : [error];

    for (const failure of failures) {
      logger.error(
        {
          provider: failure?.provider,
          status: failure?.response?.status,
          data: failure?.response?.data,
          error: failure?.message
        },
        'Erreur IA.'
      );
    }

    await sendReply(
      jid,
      moduleMessage(
        '⌬ 𝗜𝗔 𝗜𝗡𝗗𝗜𝗦𝗣𝗢𝗡𝗜𝗕𝗟𝗘',
        failures.map(explainAIFailure).join('\n')
      ),
      message
    );
    return true;
  }

  const replyText = formatAIReply(
    getResultText(answer, 'Je n’ai pas pu produire de réponse pour le moment.')
  );

  // « Sitri-Nel, présente-toi » : la photo et le texte partent dans un seul message
  if (command === 'chat' && isPresentationRequest(args)) {
    await sendOfficialImageWithText(jid, replyText, message);
    return true;
  }

  await sendReply(jid, replyText, message);

  return true;
}

async function handleImageCommand(jid, message, args) {
  if (!args) {
    await sendReply(
      jid,
      'Utilisation :\n• Ximg Naruto\n• Ximg-sasuke 3 (personnage, 5 max)\n• Ximg photo lion 2\n\nPour créer une image :\n• Ximg create un dragon futuriste bleu',
      message
    );
    return true;
  }

  if (/^create\s+/i.test(args)) {
    const prompt = args.replace(/^create\s+/i, '').trim();

    if (!prompt) {
      await sendReply(jid, 'Décris l’image que tu souhaites créer.', message);
      return true;
    }

    await generateImage(jid, message, prompt);
    return true;
  }

  await searchImage(jid, message, args);
  return true;
}

async function handleMediaCommand(jid, message, command, args) {
  if (command === 'img') return handleImageCommand(jid, message, args);

  if (command === 'syp') {
    await handleSynopsisCommand(jid, message, getMessageSender(message), args);
    return true;
  }

  if (command === 'play' || command === 'video') {
    await multimediaNotIntegrated(jid, message, command);
    return true;
  }

  return false;
}

// ------------------------------------------------------------
// 25 bis. MODULE SYNOPSIS COMPLET D'ANIMÉ / MANGA (XSYP / XSPY)
// ------------------------------------------------------------

function stripHtmlTags(raw = '') {
  return String(raw || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

async function fetchAniListMediaDetails(query) {
  const clean = normalizeAnimeQuery(query);
  if (!clean) return null;

  try {
    const data = await anilist(
      `query ($s: String) {
        Media(search: $s, type: ANIME, sort: POPULARITY_DESC) {
          id
          title { romaji english native }
          format
          episodes
          chapters
          volumes
          status
          season
          seasonYear
          averageScore
          genres
          studios(isMain: true) { nodes { name } }
          coverImage { extraLarge large }
          bannerImage
          description(asHtml: false)
          characters(sort: [ROLE, RELEVANCE], perPage: 6) {
            nodes {
              name { full }
            }
          }
        }
      }`,
      { s: clean }
    );

    if (data?.Media) return data.Media;

    const mangaData = await anilist(
      `query ($s: String) {
        Media(search: $s, type: MANGA, sort: POPULARITY_DESC) {
          id
          title { romaji english native }
          format
          episodes
          chapters
          volumes
          status
          season
          seasonYear
          averageScore
          genres
          coverImage { extraLarge large }
          bannerImage
          description(asHtml: false)
          characters(sort: [ROLE, RELEVANCE], perPage: 6) {
            nodes {
              name { full }
            }
          }
        }
      }`,
      { s: clean }
    );

    return mangaData?.Media || null;
  } catch (error) {
    logger.warn({ error: error?.message }, 'Erreur AniList Media pour Xsyp.');
    return null;
  }
}

async function handleSynopsisCommand(jid, message, sender, args) {
  const query = String(args || '').trim();

  if (!query) {
    await sendReply(
      jid,
      `📖 𝗨𝗧𝗜𝗟𝗜𝗦𝗔𝗧𝗜𝗢𝗡 𝗗𝗘 𝗫𝗦𝗬𝗣\n\nIndique le nom d'un animé ou manga pour obtenir sa fiche complète et l'image officielle de son verse :\n• Xsyp Hunter x Hunter\n• Xsyp Jujutsu Kaisen\n• Xsyp Bleach\n\n${SIGNATURE}`,
      message
    );
    return true;
  }

  try {
    await sock?.sendPresenceUpdate('composing', jid);
  } catch {
    // Sans importance
  }

  await sendReply(jid, `📖 Recherche du synopsis et de l'univers de *${query}*...`, message);

  const media = await fetchAniListMediaDetails(query);
  const titleRomaji = media?.title?.romaji || query;
  const titleEnglish = media?.title?.english && media.title.english !== titleRomaji ? ` (${media.title.english})` : '';
  const fullTitle = `${titleRomaji}${titleEnglish}`;

  const statusMap = {
    FINISHED: 'Terminé',
    RELEASING: 'En cours',
    NOT_YET_RELEASED: 'À venir',
    CANCELLED: 'Annulé',
    HIATUS: 'En pause'
  };

  const format = media?.format || 'Animé / Manga';
  const episodesInfo = media?.episodes
    ? `${media.episodes} épisodes`
    : media?.chapters
      ? `${media.chapters} chapitres`
      : 'En cours / N/A';
  const year = media?.seasonYear || 'N/A';
  const status = statusMap[media?.status] || media?.status || 'N/A';
  const score = media?.averageScore ? `${media.averageScore}%` : 'N/A';
  const studio = media?.studios?.nodes?.[0]?.name || 'N/A';
  const genres = (media?.genres || []).join(', ') || 'Action, Aventure';
  const mainChars = (media?.characters?.nodes || []).map(c => c?.name?.full).filter(Boolean).join(', ');
  const rawDesc = stripHtmlTags(media?.description || '');

  let imagePayload = null;
  const candidateUrls = [
    media?.coverImage?.extraLarge,
    media?.coverImage?.large,
    media?.bannerImage
  ].filter(Boolean);

  for (const imgUrl of candidateUrls) {
    try {
      const downloaded = await downloadImageBuffer(imgUrl);
      imagePayload = downloaded;
      break;
    } catch {
      // Essayer l'URL suivante
    }
  }

  if (!imagePayload) {
    const fallbackImgs = await collectAnimeImages(`${titleRomaji} anime cover`, 1);
    if (fallbackImgs?.[0]?.url) {
      try {
        imagePayload = await downloadImageBuffer(fallbackImgs[0].url);
      } catch {
        // Continuer sans image si indisponible
      }
    }
  }

  let synopsisBody = '';
  if (CONFIG.groqKey) {
    try {
      const aiPrompt = `Rédige une fiche synopsis ultra-complète, captivante et 100% fidèle en français pour l'œuvre "${fullTitle}".
Données officielles connues :
- Format : ${format} (${episodesInfo}, ${year}, Statut : ${status})
- Genres : ${genres}
- Studio : ${studio}
- Personnages clés : ${mainChars || 'Non précisés'}
- Description officielle : ${rawDesc || 'Utilise tes connaissances vérifiées sur cette œuvre.'}

Structure obligatoire (sans utiliser de markdown ** ni # ni tableaux) :
1. HISTOIRE & INTRIGUE : Résumé détaillé et prenant du point de départ, des enjeux et de l'évolution de l'histoire (sans spoiler la fin).
2. UNIVERS & SYSTÈME DE POUVOIRS : Explique clairement le monde, ses règles et son système de combat/pouvoirs (ex: Nen, Chakra, Bankai, Haki, Énergie Occulte, etc.).
3. PERSONNAGES PRINCIPAUX : Présente brièvement les protagonistes majeurs et leur objectif.
4. POURQUOI LE REGARDER : 2-3 phrases percutantes sur les points forts de l'œuvre.`;

      synopsisBody = await askAI(aiPrompt, jid, {
        useHistory: false,
        senderJid: sender,
        pushName: message?.pushName || '',
        factQuery: `${titleRomaji} anime synopsis universe characters`,
        maxTokens: 1600
      });
    } catch (error) {
      logger.warn({ error: error?.message }, 'Groq indisponible pour Xsyp, repli sur la description AniList.');
    }
  }

  if (!synopsisBody) {
    synopsisBody = rawDesc || `Découvre l'univers de ${fullTitle}, une œuvre incontournable mêlant ${genres.toLowerCase()}.`;
  }

  const headerCard =
    `╭━━〔 📖 𝗦𝗬𝗡𝗢𝗣𝗦𝗜𝗦 𝗢𝗙𝗙𝗜𝗖𝗜𝗘𝗟 〕━━╮\n\n` +
    `🎬 𝗧𝗜𝗧𝗥𝗘 : ${fullTitle}\n` +
    `📺 𝗙𝗢𝗥𝗠𝗔𝗧 : ${format} (${episodesInfo})\n` +
    `📅 𝗔𝗡𝗡𝗘́𝗘 : ${year} • 𝗦𝗧𝗔𝗧𝗨𝗧 : ${status}\n` +
    `🏢 𝗦𝗧𝗨𝗗𝗜𝗢 : ${studio} • ⭐ 𝗡𝗢𝗧𝗘 : ${score}\n` +
    `🏷️ 𝗚𝗘𝗡𝗥𝗘𝗦 : ${genres}\n` +
    (mainChars ? `👥 𝗣𝗘𝗥𝗦𝗢𝗡𝗡𝗔𝗚𝗘𝗦 : ${mainChars}\n` : '') +
    `\n╰━━━━━━━━━━━━━━━━━━━━━━╯`;

  const formattedBody = formatAIReply(synopsisBody);

  if (imagePayload) {
    await sock.sendMessage(
      jid,
      {
        image: imagePayload.buffer,
        mimetype: imagePayload.contentType,
        caption: `${headerCard}\n\n🌌 𝗨𝗡𝗜𝗩𝗘𝗥𝗦 : ${titleRomaji}\n${SIGNATURE}`
      },
      { quoted: message }
    );
    await sendReply(jid, formattedBody, message);
  } else {
    await sendReply(jid, `${headerCard}\n\n${formattedBody}`, message);
  }

  return true;
}

// ------------------------------------------------------------

const lastXpGainAt = new Map();

async function grantPassiveMessageXp(senderJid) {
  if (!senderJid) return;
  const now = Date.now();
  const prev = lastXpGainAt.get(senderJid) || 0;
  if (now - prev < 30000) return;
  lastXpGainAt.set(senderJid, now);
  try {
    await addRewards(senderJid, 0, 10);
  } catch {
    // Ignorer en cas d'indisponibilité DB ponctuelle
  }
}

// 25 bis. QUIZ POINTS (RÉACTIONS DU MODÉRATEUR)
// ------------------------------------------------------------

const quizPointSessions = new Map();
const quizPointLocks = new Map();

function normalizeQuizEmoji(value = '') {
  return String(value || '').replace(/\uFE0F/g, '').trim();
}

function pickFirstEmoji(text = '') {
  const t = String(text || '').trim();
  if (!t) return '';
  let first = t;
  try {
    const seg = new Intl.Segmenter('fr', { granularity: 'grapheme' });
    first = [...seg.segment(t)][0]?.segment || t;
  } catch {
    first = Array.from(t)[0] || t;
  }
  return /\p{Extended_Pictographic}/u.test(first) ? first : '';
}

function withQuizLock(chatJid, task) {
  const previous = quizPointLocks.get(chatJid) || Promise.resolve();
  const next = previous.catch(() => {}).then(task);
  quizPointLocks.set(chatJid, next);
  return next;
}

async function loadQuizSession(chatJid) {
  if (quizPointSessions.has(chatJid)) return quizPointSessions.get(chatJid);
  try {
    const res = await executeDbWithRetry({
      sql: 'SELECT state FROM quiz_points_sessions WHERE chat_jid = ?',
      args: [chatJid]
    });
    const raw = res.rows[0]?.state;
    const session = raw ? JSON.parse(String(raw)) : null;
    quizPointSessions.set(chatJid, session);
    return session;
  } catch (error) {
    logger.warn({ error: error?.message }, 'Quiz points : lecture de la session impossible.');
    return null;
  }
}

async function saveQuizSession(chatJid, session) {
  quizPointSessions.set(chatJid, session);
  try {
    await executeDbWithRetry({
      sql: `INSERT INTO quiz_points_sessions (chat_jid, state, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(chat_jid) DO UPDATE SET
              state = excluded.state,
              updated_at = excluded.updated_at`,
      args: [chatJid, JSON.stringify(session), Date.now()]
    });
  } catch (error) {
    logger.warn({ error: error?.message }, 'Quiz points : sauvegarde de la session impossible.');
  }
}

async function deleteQuizSession(chatJid) {
  quizPointSessions.set(chatJid, null);
  try {
    await executeDbWithRetry({
      sql: 'DELETE FROM quiz_points_sessions WHERE chat_jid = ?',
      args: [chatJid]
    });
  } catch (error) {
    logger.warn({ error: error?.message }, 'Quiz points : suppression de la session impossible.');
  }
}

function rankQuizPlayers(session) {
  return Object.entries(session?.scores || {})
    .filter(([, points]) => Number(points) > 0)
    .sort(
      (a, b) =>
        Number(b[1]) - Number(a[1]) ||
        Number(session.lastAt?.[a[0]] || 0) - Number(session.lastAt?.[b[0]] || 0)
    )
    .map(([jid, points]) => ({ jid, points: Number(points) }));
}

function sameUser(a, b) {
  if (!a || !b) return false;
  return getNumber(normalizeJid(a)) === getNumber(normalizeJid(b));
}

const QUIZ_THANKS_TEXT = 'Merci pour la participation au Sitri~Quiz';

// Compte (ou retire) un point quand l'animateur du quiz met / enlève l'émoji
async function applyQuizReaction({ chatJid, targetKey, emoji, byJid }) {
  if (!chatJid || !targetKey?.id) return;

  await withQuizLock(chatJid, async () => {
    const session = await loadQuizSession(chatJid);
    if (!session) return;

    // Seul l'animateur (celui qui a lancé Xstart) peut donner des points
    const byHost = session.host ? sameUser(byJid, session.host) : isOwner(byJid);
    if (!byHost) return;

    const targetId = targetKey.id;
    const previous = session.awarded[targetId];
    const wanted = normalizeQuizEmoji(session.emoji);
    const given = normalizeQuizEmoji(emoji);

    if (given && given === wanted) {
      if (previous) return;

      const player = getMessageSender({
        key: { ...targetKey, remoteJid: targetKey.remoteJid || chatJid }
      });
      if (!player) return;

      // L'animateur ne se marque pas de points lui-même
      if (session.host ? sameUser(player, session.host) : isOwner(player)) return;

      session.scores[player] = Number(session.scores[player] || 0) + 1;
      session.lastAt[player] = Date.now();
      session.awarded[targetId] = player;
      await saveQuizSession(chatJid, session);
      return;
    }

    if (previous) {
      const left = Math.max(0, Number(session.scores[previous] || 1) - 1);
      if (left === 0) {
        delete session.scores[previous];
        delete session.lastAt[previous];
      } else {
        session.scores[previous] = left;
      }
      delete session.awarded[targetId];
      await saveQuizSession(chatJid, session);
    }
  });
}

async function quizPlayerLabel(jid) {
  let name = '';
  try {
    name = (await getUserMemory(jid)).name || '';
  } catch {}
  return name || `+${getNumber(jid)}`;
}

function quizPlaceLabel(index) {
  if (index === 0) return '🥇 1er';
  if (index === 1) return '🥈 2e';
  if (index === 2) return '🥉 3e';
  return `▫️ ${index + 1}e`;
}

function quizBold(text = '') {
  return Array.from(String(text))
    .map(ch => {
      const c = ch.codePointAt(0);
      if (c >= 65 && c <= 90) return String.fromCodePoint(0x1d5d4 + c - 65);
      if (c >= 97 && c <= 122) return String.fromCodePoint(0x1d5ee + c - 97);
      if (c >= 48 && c <= 57) return String.fromCodePoint(0x1d7ec + c - 48);
      return ch;
    })
    .join('');
}

const QUIZ_BADGES = ['🥇', '🥈', '🥉'];

// Liste compacte des joueurs, même style que le menu du bot
function buildQuizBoard({ title = 'RÉCAPITULATIF', rows, info = '' }) {
  const out = [
    '*╭─〔 ⌬ SITRI~QUIZ 〕*',
    '*│*',
    `*├ ◈ 📋 ${title}*`,
    `*├ ◈ 👥 Participants : ${rows.length}*`
  ];
  if (info) out.push(`*├ ◈ ${info}*`);
  out.push('*│*');
  rows.forEach((row, i) => {
    out.push(`*├ ◈ ${row.label} ${row.points}p${QUIZ_BADGES[i] || ''}*`);
  });
  out.push('*│*', '*╰━━━━━━━━━━━━━━━━━━━━━*');
  return out.join('\n');
}

// L'animateur envoie l'émoji du quiz EN RÉPONSE au message d'un joueur
async function handleQuizEmojiReply(jid, message, text) {
  const raw = String(text || '').trim();
  if (!raw || raw.length > 12 || !/\p{Extended_Pictographic}/u.test(raw)) return false;

  const given = normalizeQuizEmoji(raw);
  if (!given) return false;

  const session = await withQuizLock(jid, () => loadQuizSession(jid));
  if (!session || normalizeQuizEmoji(session.emoji) !== given) return false;

  const byJid = getMessageSender(message);
  const byHost = session.host ? sameUser(byJid, session.host) : isOwner(byJid);
  if (!byHost) return false;

  const context = getQuotedMessage(message);
  if (!context?.stanzaId) return false;

  await applyQuizReaction({
    chatJid: jid,
    targetKey: {
      id: context.stanzaId,
      remoteJid: jid,
      participant: context.participant,
      fromMe: Boolean(context.participant) && isOwner(context.participant)
    },
    emoji: raw,
    byJid
  });

  return true;
}

async function handleQuizPointsCommand(jid, message, command, args, ownerCommand) {
  const sender = getMessageSender(message);

  if (command === 'start') {
    const emoji = pickFirstEmoji(args);
    if (!emoji) {
      await sendReply(
        jid,
        '🧠 Utilisation : Xstart 🟩\nMets un espace puis l’émoji qui validera les bonnes réponses.',
        message
      );
      return;
    }

    if (autoQuizzes.has(jid)) {
      await sendReply(
        jid,
        '🧠 Un Sitri~Quiz est déjà en cours ici. Termine-le avec Xend avant d’en lancer un autre.',
        message
      );
      return;
    }

    const existing = await withQuizLock(jid, () => loadQuizSession(jid));
    if (existing) {
      const players = rankQuizPlayers(existing).length;
      await sendReply(
        jid,
        `🧠 Un quiz est déjà en cours ici (émoji ${existing.emoji}, ${players} participant(s) avec des points).\nXrecap pour le classement, Xtab pour le terminer, Xend pour l’annuler.`,
        message
      );
      return;
    }

    await withQuizLock(jid, () =>
      saveQuizSession(jid, {
        emoji,
        host: sender,
        startedAt: Date.now(),
        scores: {},
        lastAt: {},
        awarded: {}
      })
    );

    // Discret : juste une réaction sous la commande, sans message ni notification
    try {
      await sock.sendMessage(jid, { react: { text: emoji, key: message.key } });
    } catch (error) {
      logger.warn({ error: error?.message }, 'Quiz points : réaction de confirmation impossible.');
    }
    return;
  }

  const session = await withQuizLock(jid, () => loadQuizSession(jid));
  if (!session) {
    await sendReply(jid, '🧠 Aucun quiz en cours ici. Lance-en un avec Xstart 🟩.', message);
    return;
  }

  // Seul l'animateur (ou le créateur du bot) peut utiliser Xrecap / Xtab
  const canManage = ownerCommand || (session.host && sameUser(sender, session.host));
  if (!canManage) return;

  const ranking = rankQuizPlayers(session);

  if (command === 'recap') {
    if (!ranking.length) {
      await sendReply(
        jid,
        `📊 Aucun point pour l’instant (émoji ${session.emoji}).`,
        message
      );
      return;
    }

    const rows = [];
    for (const player of ranking) {
      const label = (await quizPlayerLabel(player.jid)).slice(0, 18);
      rows.push({ label, points: player.points });
    }

    await sendReply(jid, buildQuizBoard({ title: 'RÉCAP EN COURS', rows }), message);
    return;
  }

  if (command === 'tab') {
    if (!ranking.length) {
      await deleteQuizSession(jid);
      await sendReply(jid, '🏁 Quiz terminé : aucun point n’a été attribué.', message);
      return;
    }

    const rows = ranking.map(player => ({
      label: `@${getNumber(player.jid)}`,
      points: player.points
    }));

    await sock.sendMessage(jid, {
      text: buildQuizBoard({ title: 'RÉCAPITULATIF', rows }),
      mentions: ranking.map(player => player.jid)
    });

    await sleep(800);
    await sock.sendMessage(jid, { text: QUIZ_THANKS_TEXT });

    await deleteQuizSession(jid);
  }
}

// ------------------------------------------------------------
// 25 ter. SITRI~QUIZ : quiz automatique par catégories
// ------------------------------------------------------------

const AUTO_QUIZ_CATEGORIES = {
  multivers: { label: 'Multivers', icon: '🌌', desc: 'questions sur les animés' },
  id: { label: 'ID', icon: '🖼️', desc: 'identifie le personnage sur l’image' },
  idv: { label: 'IDV', icon: '🎴', desc: 'identifie l’univers sur l’affiche' },
  cg: { label: 'CG', icon: '🧠', desc: 'culture générale' }
};
const AUTO_QUIZ_COUNTS = [10, 20, 30];
const AUTO_QUIZ_TIME_MS = 20000;
const AUTO_QUIZ_SETUP_TIMEOUT_MS = 3 * 60 * 1000;

const autoQuizzes = new Map();
const quizBotTexts = new Set();
const quizBotIds = new Set();

function rememberQuizBotText(text) {
  const t = String(text || '').trim();
  if (!t) return;
  quizBotTexts.add(t);
  if (quizBotTexts.size > 300) quizBotTexts.delete(quizBotTexts.values().next().value);
}

// Envoie un message du quiz et le mémorise pour ne pas le prendre pour une réponse
async function quizSend(jid, content, options = {}) {
  rememberQuizBotText(content.text || content.caption);
  const sent = await sock.sendMessage(jid, content, options);
  const id = sent?.key?.id;
  if (id) {
    quizBotIds.add(id);
    if (quizBotIds.size > 300) quizBotIds.delete(quizBotIds.values().next().value);
  }
  return sent;
}

function isQuizBotEcho(message, text) {
  if (!message?.key?.fromMe) return false;
  return quizBotIds.has(message.key.id) || quizBotTexts.has(String(text || '').trim());
}

// --- Reconnaissance des réponses (fautes légères tolérées, pas d'orthographes inventées)

function normalizeLoose(value = '') {
  return String(value)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(
        prev[j] + 1,
        cur[j - 1] + 1,
        prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)
      );
    }
    prev = cur;
  }
  return prev[n];
}

const QUIZ_VOWELS = new Set(['a', 'e', 'i', 'o', 'u', 'y']);

// « sasuka » pour « sasuke » : une voyelle remplacée par une autre change le mot, ce n'est pas une faute de frappe
function isVowelSwapOnly(a, b) {
  if (a.length !== b.length) return false;
  let diffs = 0;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      if (!(QUIZ_VOWELS.has(a[i]) && QUIZ_VOWELS.has(b[i]))) return false;
      diffs++;
    }
  }
  return diffs > 0;
}

// Orthographe EXACTE exigée : une lettre en moins, en trop ou remplacée = refusé.
// Seules les variantes de translittération courantes sont équivalentes (ou/oo/oh -> o, uu -> u...),
// ainsi que les espaces et tirets (« Dokja » = « Dok-ja »).
function romanKey(value = '') {
  return String(value)
    .replace(/ /g, '')
    .replace(/ou|oo|oh/g, 'o')
    .replace(/uu/g, 'u')
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'e')
    .replace(/ii/g, 'i');
}

function fuzzyEqual(a, b) {
  if (a === b) return true;
  const x = String(a).replace(/ /g, '');
  const y = String(b).replace(/ /g, '');
  if (x === y) return true;
  return romanKey(x) === romanKey(y);
}

const QUIZ_STOPWORDS = new Set(['le', 'la', 'les', 'l', 'un', 'une', 'des', 'du', 'de', 'd', 'et', 'the', 'of', 'a', 'an', 'au', 'aux', 'en', 'da', 'di', 'del', 'della', 'von', 'van', 'der']);

function significantTokens(value) {
  return normalizeLoose(value)
    .split(' ')
    .filter(token => token && !QUIZ_STOPWORDS.has(token));
}

function stripSubtitles(text = '') {
  return String(text || '')
    .split(/\s*[:\-–—(|/]\s*/)[0]
    .trim();
}

// « pas Rome », « Rome ou Paris » : une réponse niée ou hésitante n'est pas une réponse
const QUIZ_HEDGE_WORDS = new Set(['pas', 'non', 'jamais', 'ni', 'aucun', 'aucune', 'ou']);

function isHedgedAnswer(submitted, expectedTexts = []) {
  const subWords = normalizeLoose(submitted).split(' ').filter(Boolean);
  if (!subWords.some(w => QUIZ_HEDGE_WORDS.has(w))) return false;
  const expectedWords = new Set(expectedTexts.flatMap(t => normalizeLoose(t).split(' ')));
  return subWords.some(w => QUIZ_HEDGE_WORDS.has(w) && !expectedWords.has(w));
}

// Variantes proposées par l'IA : on garde seulement celles qui sont de vraies variantes
function cleanQuizAlts(alts, question = '') {
  const questionTokens = new Set(significantTokens(question));
  return (Array.isArray(alts) ? alts : [])
    .map(a => String(a || '').trim())
    .filter(a => {
      const tokens = significantTokens(a);
      if (!tokens.length || a.length < 3 || a.length > 60) return false;
      return tokens.some(t => !questionTokens.has(t));
    })
    .slice(0, 8);
}

// Faute de frappe sur un mot attendu (« Happu » pour « Happy ») : jamais acceptée, même par le juge IA.
// Les variantes réelles (Tohru/Tooru, Kyubi/Kyuubi...) sont déjà reconnues avant, par les équivalences de translittération.
function isLikelyTypo(submitted, question) {
  const subTokens = significantTokens(submitted);
  if (!subTokens.length) return false;

  const candTokens = [
    ...new Set([question.answer, ...(question.alts || [])].filter(Boolean).flatMap(c => significantTokens(c)))
  ];
  if (!candTokens.length) return false;

  for (const t of subTokens) {
    if (candTokens.some(c => fuzzyEqual(t, c))) continue;
    const nearMiss = candTokens.some(
      c => c.length >= 4 && t.length >= 4 && levenshtein(t, c) <= (c.length >= 7 ? 2 : 1)
    );
    if (nearMiss) return true;
  }
  return false;
}

function isQuizAnswerCorrect(submitted, question) {
  const sub = normalizeLoose(submitted);
  if (!sub) return false;

  const subTokens = significantTokens(submitted);
  const rawCandidates = [question.answer, ...(question.alts || [])].filter(Boolean);
  const expanded = [];
  for (const raw of rawCandidates) {
    expanded.push(raw);
    const shortTitle = stripSubtitles(raw);
    if (shortTitle && shortTitle !== raw && shortTitle.length >= 4) {
      expanded.push(shortTitle);
    }
  }

  const candidates = [...new Set(expanded.map(normalizeLoose).filter(Boolean))];

  if (isHedgedAnswer(submitted, candidates)) return false;

  for (const cand of candidates) {
    if (sub === cand || fuzzyEqual(sub, cand)) return true;

    // Titre principal sans sous-titre (ex. "Mushoku Tensei" pour "Mushoku Tensei: Jobless Reincarnation")
    if (question.kind === 'poster' && sub.length >= 5 && (cand.startsWith(sub + ' ') || sub.startsWith(cand + ' '))) {
      return true;
    }

    const candTokens = significantTokens(cand);
    if (!candTokens.length || !subTokens.length) continue;

    // Tous les mots attendus sont retrouvés (ordre libre, fautes légères)
    if (candTokens.every(ct => subTokens.some(st => fuzzyEqual(st, ct)))) return true;

    // Les mots déjà présents dans la question n'ont pas à être répétés
    if (question.type === 'text' && question.question) {
      const inQuestion = new Set(significantTokens(question.question));
      const needed = candTokens.filter(ct => !inQuestion.has(ct));
      if (needed.length && needed.length < candTokens.length && needed.every(ct => subTokens.some(st => fuzzyEqual(st, ct)))) {
        return true;
      }
    }

    // Personnage (ID) : le prénom seul suffit
    if (question.type === 'image' && question.kind !== 'poster' && subTokens.length === 1 && subTokens[0].length >= 3 && cand === normalizeLoose(question.answer)) {
      const rawTokens = normalizeLoose(question.answer).split(' ').filter(Boolean);
      const accepted = [rawTokens[0]];
      if (rawTokens.length >= 3) accepted.push(rawTokens[rawTokens.length - 1]);
      if (accepted.some(ct => ct && ct.length >= 3 && fuzzyEqual(subTokens[0], ct))) return true;
    }
  }

  return false;
}

// --- Génération des questions

async function groqJson(prompt, maxTokens = 3500, temperature = 0.6) {
  const models = [...new Set([CONFIG.groqModel, ...GROQ_FALLBACK_MODELS])].filter(Boolean);
  let lastError = null;

  for (const m of models) {
    try {
      const res = await axios.post(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          model: m,
          messages: [
            {
              role: 'system',
              content: 'Tu es un générateur de quiz rigoureux. Tu réponds uniquement par un objet JSON valide.'
            },
            { role: 'user', content: prompt }
          ],
          temperature,
          ...groqModelTuning(m, maxTokens),
          response_format: { type: 'json_object' }
        },
        { headers: { Authorization: `Bearer ${CONFIG.groqKey}` }, timeout: 45000 }
      );
      CONFIG.groqModel = m;
      return JSON.parse(res.data?.choices?.[0]?.message?.content || '{}');
    } catch (err) {
      lastError = err;
      const status = err?.response?.status;
      if (status === 429 || status === 404 || status >= 500) continue;
      throw err;
    }
  }
  throw lastError || new Error('Groq JSON indisponible.');
}

// Juge une réponse : traductions (VO, VF, VOSTFR, anglais, romaji), fautes, formulations différentes
async function judgeQuizAnswer(question, playerText) {
  try {
    const extra = [];
    if (question.univers) extra.push(`Œuvre : ${question.univers}`);
    if (Array.isArray(question.alts) && question.alts.length) {
      extra.push(`Autres réponses déjà acceptées : ${question.alts.join(' ; ')}`);
    }
    if (Array.isArray(question.keypoints) && question.keypoints.length) {
      extra.push(`Idées essentielles : ${question.keypoints.join(' ; ')}`);
    }

    const questionText =
      question.question ||
      (question.kind === 'poster'
        ? 'Quel est le titre de l\'animé (l\'univers) montré sur l\'affiche ?'
        : 'Quel est le nom du personnage montré sur l\'image ?');

    const { data } = await quizLlmJson(
      `Tu es juge d'un quiz entre fans, attentif mais rigoureux. Lis bien la réponse du joueur.
Question : ${questionText}
Réponse attendue : ${question.answer}
${extra.length ? `${extra.join('\n')}\n` : ''}Réponse du joueur : ${playerText}

Règles :
- Compare d'abord avec la réponse attendue : si le joueur donne une autre personne, un autre pays, un autre lieu ou une autre chose que celle attendue, REFUSE (ex. « Brésil » quand la réponse attendue est « Allemagne »), même si c'est lié à la question.
- Ignore totalement les majuscules, accents, virgules, deux-points, tirets, apostrophes et la ponctuation.
- Pour un titre d'animé/manga (affiche), ACCEPTE le titre principal sans le sous-titre (ex. « Mushoku Tensei » pour « Mushoku Tensei: Jobless Reincarnation », « Konosuba » pour « KonoSuba: God's Blessing on This Wonderful World! », « Re:Zero » pour « Re:Zero - Starting Life in Another World »).
- ACCEPTE toute orthographe, transcription ou traduction qui EXISTE réellement pour cette réponse (VO, VF, VOSTFR, anglais, romaji, coréen romanisé...) : ex. « Tohru » et « Tooru », « Dokja » et « Dok-ja », « Najenda » et « Nadezhda Najenda », « Vide infini » / « Vide incommensurable » / « Infinite Void ». Vérifie qu'elle existe vraiment : si oui, ACCEPTE ; si c'est une faute de frappe ou d'orthographe (lettre en moins, en trop ou changée, ex. « Happu » ou « Happi » pour « Happy », « Luffi » pour « Luffy », « Sasuka » pour « Sasuke »), REFUSE : ces écritures n'existent pas.
- Si la question contient déjà le mot générique (souffle, technique, forme, titan, épée...), le mot distinctif seul suffit (ex. « insecte » pour « Souffle de l'insecte », « originel » pour « Titan originel »).
- Personnage d'une œuvre : accepte le prénom, le nom de famille ou le nom d'usage seul quand il désigne ce personnage de façon unique parmi les personnages connus de l'œuvre (ex. « Gojo », « Isagi », « Uzui », « Urahara »). REFUSE le nom de famille seul quand d'autres membres connus de la famille le portent (ex. « Uchiha » pour Sasuke, « Elric », « Zoldyck »).
- Personne réelle : accepte le nom de famille, le nom complet ou le nom d'usage universel (« Napoléon » pour Napoléon Bonaparte ; « de Vinci » ou « da Vinci » pour Léonard de Vinci) ; REFUSE un prénom seul qui n'identifie pas la personne (ex. « Léonard »).
- Question d'explication (« pourquoi / comment ») : accepte si la ou les idées essentielles listées sont présentes, même avec d'autres mots ; REFUSE si l'idée essentielle manque, si la réponse est trop vague (« pour le pouvoir », « parce que c'est le méchant ») ou si elle contredit la réponse attendue.
- REFUSE si c'est hors sujet, faux, trop vague ou si cela désigne autre chose. REFUSE aussi si le joueur nie, hésite entre plusieurs réponses (« X ou Y ») ou en propose plusieurs. En cas de doute, REFUSE.
Réponds en JSON : {"correct": true} ou {"correct": false}`,
      { prefer: 'groq', maxTokens: 150, temperature: 0 }
    );
    return data?.correct === true;
  } catch (error) {
    logger.warn({ error: error?.message }, 'Sitri~Quiz : juge indisponible.');
    return false;
  }
}

// ─── Niveaux et historique des questions (jamais deux fois la même question) ───

const AUTO_QUIZ_LEVELS = {
  facile: { label: 'Facile', icon: '🟢' },
  moyen: { label: 'Moyen', icon: '🟡' },
  intermediaire: { label: 'Intermédiaire', icon: '🟠' },
  eleve: { label: 'Difficile', icon: '🔴' }
};

// CG et Multivers ont 4 niveaux ; ID et IDV gardent facile / moyen / difficile
function quizLevelsFor(category) {
  return category === 'multivers' || category === 'cg'
    ? ['facile', 'moyen', 'intermediaire', 'eleve']
    : ['facile', 'moyen', 'eleve'];
}

function matchQuizLevel(text) {
  const n = normalizeLoose(text);
  if (!n) return null;
  if (['facile', 'easy', 'simple'].includes(n)) return 'facile';
  if (['moyen', 'medium', 'normal'].includes(n)) return 'moyen';
  if (['intermediaire', 'intermediare', 'inter', 'interm', 'intermedaire'].includes(n)) return 'intermediaire';
  if (['eleve', 'haut', 'difficile', 'hard', 'expert', 'dur'].includes(n)) return 'eleve';
  return null;
}

const quizHistoryCache = new Map();

async function loadQuizHistory(category) {
  const cached = quizHistoryCache.get(category);
  if (cached) return cached;

  const history = { keys: new Set(), recent: [], times: new Map() };
  try {
    const res = await executeDbWithRetry({
      sql: 'SELECT key, label, created_at FROM quiz_question_history WHERE category = ? ORDER BY created_at DESC LIMIT 8000',
      args: [category]
    });
    for (const row of res.rows || []) {
      history.keys.add(String(row.key));
      history.times.set(String(row.key), Number(row.created_at) || 0);
      if (row.label) history.recent.push(String(row.label));
    }
  } catch (error) {
    logger.warn({ error: error?.message }, 'Sitri~Quiz : historique des questions illisible.');
  }

  quizHistoryCache.set(category, history);
  return history;
}

// Mémorise une question au moment où elle est posée, pour ne plus jamais la reposer
async function markQuizQuestionAsked(category, question) {
  const entries = [...(Array.isArray(question?.histKeys) ? question.histKeys : [])];
  if (!entries.length) return;

  // Culture générale : on retient aussi la réponse, pour ne pas reposer le même fait reformulé
  if (category === 'cg' && question?.answerType !== 'explication' && question?.answer) {
    const answerKey = normalizeLoose(question.answer);
    if (answerKey.length > 2) entries.push({ key: `a:${answerKey}`, label: '' });
  }

  const history = await loadQuizHistory(category);
  for (const entry of entries) {
    if (!entry?.key) continue;
    history.keys.add(entry.key);
    history.times.set(entry.key, Date.now());
    if (entry.label) history.recent.unshift(entry.label);

    try {
      await executeDbWithRetry({
        sql: `INSERT INTO quiz_question_history (category, key, label, created_at)
              VALUES (?, ?, ?, ?)
              ON CONFLICT(category, key) DO UPDATE SET
                label = excluded.label,
                created_at = excluded.created_at`,
        args: [category, entry.key, entry.label || '', Date.now()]
      });
    } catch (error) {
      logger.warn({ error: error?.message }, 'Sitri~Quiz : historique non enregistré.');
    }
  }
  if (history.recent.length > 800) history.recent.length = 800;
  history.tokenSets = null;
}

async function pruneQuizHistory(category) {
  try {
    await executeDbWithRetry({
      sql: `DELETE FROM quiz_question_history
            WHERE category = ?
              AND key NOT IN (
                SELECT key FROM quiz_question_history WHERE category = ? ORDER BY created_at DESC LIMIT 4000
              )`,
      args: [category, category]
    });
  } catch {
    // Sans importance
  }
}

function shuffleInPlace(list) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

// --- Anti-répétition (culture générale) : même réponse récente ou question quasi identique = refusée
const QUIZ_ANSWER_REUSE_DAYS = 120;

function quizTokenSet(text) {
  return new Set(significantTokens(text));
}

function quizHistoryTokenSets(history) {
  if (!history.tokenSets) {
    history.tokenSets = history.recent
      .slice(0, 700)
      .map(label => quizTokenSet(label))
      .filter(set => set.size >= 3);
  }
  return history.tokenSets;
}

function isNearDuplicateQuestion(question, tokenSets) {
  const tokens = quizTokenSet(question);
  if (tokens.size < 3) return false;
  for (const other of tokenSets) {
    let common = 0;
    for (const token of tokens) if (other.has(token)) common++;
    if (common >= 3 && common / Math.min(tokens.size, other.size) >= 0.75) return true;
  }
  return false;
}

function isRepeatedCgQuestion(history, q, extraTokenSets = []) {
  if (q.answerType !== 'explication') {
    const answerKey = normalizeLoose(q.answer);
    if (answerKey.length > 2) {
      const askedAt = history.times?.get(`a:${answerKey}`) || 0;
      if (askedAt && Date.now() - askedAt < QUIZ_ANSWER_REUSE_DAYS * 86400000) return true;
    }
  }
  return isNearDuplicateQuestion(q.question, [...quizHistoryTokenSets(history), ...extraTokenSets]);
}

// ------------------------------------------------------------
// BANQUE DE QUESTIONS (Multivers et CG) : relues une par une, aucune attente
// Format Multivers : [univers, question, réponse, [variantes acceptées], [idées essentielles]]
// Format CG        : [question, réponse, [variantes acceptées], [idées essentielles]]
// Si les « idées essentielles » sont remplies, c'est une question d'EXPLICATION (« pourquoi... ? ») :
// la réponse du joueur est jugée sur le sens, pas sur l'orthographe.
// Pour en ajouter : copie une ligne, change le texte, garde la virgule à la fin.
// ------------------------------------------------------------

const QUIZ_BANK_MULTIVERS = {
  facile: [
    ["Naruto","Quel est le nom du village caché dont Naruto est originaire ?","Konoha",["Konohagakure","Village de la Feuille","La Feuille"]],
    ["One Piece","Comment s'appelle le capitaine de l'équipage du Chapeau de paille ?","Monkey D. Luffy",["Luffy","Monkey D Luffy"]],
    ["Dragon Ball","Comment s'appelle le héros saiyan élevé sur Terre, aux cheveux noirs en pics ?","Son Goku",["Goku","Sangoku","San Goku","Kakarot"]],
    ["Bleach","Comment s'appelle le lycéen aux cheveux orange qui devient Shinigami remplaçant ?","Ichigo Kurosaki",["Ichigo","Kurosaki Ichigo"]],
    ["L'Attaque des Titans","Comment s'appelle le héros qui jure d'exterminer tous les Titans après la chute de sa ville ?","Eren Jäger",["Eren","Eren Yeager","Eren Jaeger","Eren Jager","Eren Yaeger"]],
    ["Death Note","Comment s'appelle le lycéen brillant qui trouve le Death Note ?","Light Yagami",["Light","Raito","Yagami Light","Raito Yagami"]],
    ["Fullmetal Alchemist","Comment s'appelle le frère aîné Elric, surnommé l'Alchimiste d'acier ?","Edward Elric",["Edward","Ed","Ed Elric"]],
    ["My Hero Academia","Comment s'appelle le héros numéro 1 qui transmet son Alter à Izuku ?","All Might",["Allmight","Toshinori Yagi","Toshinori"]],
    ["Demon Slayer","Comment s'appelle le jeune héros dont la famille est massacrée par un démon ?","Tanjiro Kamado",["Tanjiro","Kamado Tanjiro"]],
    ["Jujutsu Kaisen","Comment s'appelle le lycéen qui avale un doigt de Sukuna ?","Yuji Itadori",["Yuji","Itadori","Itadori Yuji"]],
    ["Hunter x Hunter","Comment s'appelle le jeune héros qui part à la recherche de son père, Ging ?","Gon Freecss",["Gon","Gon Freecs","Gon Freeces"]],
    ["Fairy Tail","Comment s'appelle le mage aux cheveux roses qui crache du feu ?","Natsu Dragneel",["Natsu","Natsu Dragnir","Dragneel Natsu"]],
    ["Sword Art Online","Comment s'appelle le héros surnommé le Spadassin noir ?","Kirito",["Kazuto Kirigaya","Kirigaya Kazuto","Kazuto","Kirigaya"]],
    ["Tokyo Ghoul","Comment s'appelle l'étudiant qui devient mi-humain mi-goule ?","Ken Kaneki",["Kaneki","Kaneki Ken"]],
    ["One Punch Man","Comment s'appelle le héros chauve capable de vaincre n'importe qui en un seul coup de poing ?","Saitama",[]],
    ["Pokémon","Quel Pokémon électrique de couleur jaune accompagne Sacha ?","Pikachu",[]],
    ["Chainsaw Man","Comment s'appelle le chien-démon tronçonneuse qui fusionne avec Denji ?","Pochita",[]],
    ["Spy x Family","Quel est le nom de code de l'espion qui se fait passer pour un père de famille ?","Twilight",["Crépuscule","Loid Forger","Loid"]],
    ["Haikyu!!","Quel sport est pratiqué dans cet animé ?","Volley-ball",["Volley","Volleyball","Volley ball"]],
    ["Black Clover","Comment s'appelle le héros né sans aucune magie ?","Asta",[]],
    ["Cowboy Bebop","Comment s'appelle le chasseur de primes principal, ancien membre du Syndicat du Dragon rouge ?","Spike Spiegel",["Spike"]],
    ["Neon Genesis Evangelion","Comment s'appelle le jeune pilote de l'EVA-01 ?","Shinji Ikari",["Shinji","Ikari Shinji"]],
    ["Code Geass","Comment s'appelle le prince exilé qui obtient le pouvoir du Geass ?","Lelouch",["Lelouch Lamperouge","Lelouch vi Britannia","Lamperouge"]],
    ["Steins;Gate","Comment s'appelle le « savant fou » autoproclamé du laboratoire ?","Rintaro Okabe",["Okabe","Rintarou Okabe","Okabe Rintaro","Kyouma Hououin","Hououin Kyouma","Okarin"]],
    ["Dr. Stone","Comment s'appelle le génie scientifique qui veut reconstruire la civilisation ?","Senku Ishigami",["Senku","Ishigami Senku"]],
    ["Mob Psycho 100","Comment s'appelle le jeune esper aux pouvoirs immenses ?","Shigeo Kageyama",["Mob","Kageyama Shigeo","Shigeo"]],
    ["Re:Zero","Comment s'appelle le héros qui revient dans le temps à chaque mort ?","Subaru Natsuki",["Subaru","Natsuki Subaru"]],
    ["JoJo's Bizarre Adventure","Comment s'appelle la manifestation d'énergie spirituelle qui combat aux côtés du personnage ?","Stand",["Un Stand","Les Stands","Stands"]],
    ["Berserk","Comment s'appelle le héros, un guerrier à la grande épée et au bras mécanique ?","Guts",["Gatsu"]],
    ["Vinland Saga","Quel peuple de guerriers du Nord est au cœur de l'histoire ?","Vikings",["Les Vikings","Viking"]],
    ["Blue Lock","Quel sport est au cœur de l'histoire ?","Football",["Foot","Le football","Soccer"]],
    ["Détective Conan","Quel est le vrai nom du détective lycéen devenu enfant ?","Shinichi Kudo",["Shinichi","Kudo Shinichi","Jimmy Kudo","Jimmy"]],
    ["Yu-Gi-Oh!","Comment s'appelle le héros qui résout le Puzzle du Millenium ?","Yugi Muto",["Yugi","Yugi Mutou","Muto Yugi"]],
    ["Sailor Moon","Comment s'appelle le chat noir parlant qui guide Usagi ?","Luna",[]]
  ],
  moyen: [
    ["Naruto","Quel clan possède le Sharingan ?","Uchiwa",["Uchiha","Les Uchiwa","Clan Uchiwa","Clan Uchiha"]],
    ["One Piece","Quel fruit du démon Luffy a-t-il mangé ?","Gomu Gomu no Mi",["Gum Gum","Gomu Gomu","Fruit du caoutchouc","Fruit Gum-Gum","Gum-Gum","Fruit du Gum-Gum"]],
    ["Dragon Ball","Comment s'appelle la planète natale des Saiyans, détruite par Freezer ?","Végéta",["Vegeta","Planète Végéta","Planète Vegeta"]],
    ["Bleach","Comment s'appelle le zanpakutō d'Ichigo au début de l'histoire ?","Zangetsu",[]],
    ["L'Attaque des Titans","Comment s'appelle le mur le plus extérieur, celui qui protège l'humanité en premier ?","Maria",["Mur Maria","Wall Maria"]],
    ["Death Note","Comment s'appelle le Shinigami qui laisse tomber son Death Note dans le monde humain ?","Ryuk",["Ryuku","Ryuuku","Ryûku"]],
    ["Fullmetal Alchemist","Quel objet légendaire les frères Elric recherchent-ils pour retrouver leur corps ?","Pierre philosophale",["La pierre philosophale","Philosopher's Stone"]],
    ["My Hero Academia","Quel est l'Alter de Katsuki Bakugo ?","Explosion",["L'explosion"]],
    ["Demon Slayer","Comment s'appelle la petite sœur de Tanjiro, transformée en démon ?","Nezuko",["Nezuko Kamado"]],
    ["Jujutsu Kaisen","Comment s'appelle le professeur au bandeau, considéré comme le plus puissant sorcier ?","Satoru Gojo",["Gojo","Satoru","Gojo Satoru"]],
    ["Hunter x Hunter","Comment s'appelle le meilleur ami de Gon, issu d'une famille d'assassins ?","Killua Zoldyck",["Killua","Kirua","Kirua Zoldik","Killua Zoldick","Killua Zaoldyeck"]],
    ["Fairy Tail","Comment s'appelle le chat bleu ailé, compagnon de Natsu ?","Happy",[]],
    ["Sword Art Online","Comment s'appelle la partenaire de Kirito, surnommée l'Éclair ?","Asuna",["Asuna Yuuki","Asuna Yuki","Yuuki Asuna"]],
    ["Tokyo Ghoul","Comment s'appelle le café où travaille Kaneki ?","Anteiku",["Café Anteiku","Antei Ku"]],
    ["One Punch Man","Comment s'appelle le cyborg disciple de Saitama ?","Genos",["Genosu"]],
    ["Pokémon","Comment s'appelle la ville natale de Sacha ?","Bourg Palette",["Bourg-Palette","Pallet Town","Pallet"]],
    ["Chainsaw Man","Comment s'appelle le démon du sang qui devient la partenaire de Denji ?","Power",["Pawa"]],
    ["Spy x Family","Quel est le véritable métier secret de Yor Forger ?","Assassin",["Assassine","Tueuse à gages","Tueuse"]],
    ["Haikyu!!","Comment s'appelle le lycée de Hinata et Kageyama ?","Karasuno",["Lycée Karasuno"]],
    ["Black Clover","Comment s'appelle l'ordre de chevaliers magiques dont Asta fait partie ?","Les Taureaux noirs",["Taureaux noirs","Black Bull","Black Bulls","Taureau noir","Les Black Bulls"]],
    ["Cowboy Bebop","Comment s'appelle la chasseuse de primes séductrice, couverte de dettes ?","Faye Valentine",["Faye"]],
    ["Neon Genesis Evangelion","Comment s'appelle l'organisation dirigée par Gendo Ikari ?","NERV",["Nerv"]],
    ["Code Geass","Comment s'appelle l'empire que Lelouch veut détruire ?","Britannia",["Empire de Britannia","Sainte Britannia","L'empire de Britannia","Empire Britannien"]],
    ["Steins;Gate","Dans quel quartier de Tokyo se déroule l'histoire ?","Akihabara",["Akiba"]],
    ["Dr. Stone","Comment s'appelle le meilleur ami costaud de Senku ?","Taiju Oki",["Taiju","Taiju Ooki","Oki Taiju"]],
    ["Mob Psycho 100","Comment s'appelle le « maître » charlatan de Mob ?","Reigen Arataka",["Reigen","Arataka Reigen","Arataka"]],
    ["Re:Zero","Comment s'appelle la demi-elfe aux cheveux argentés que Subaru veut protéger ?","Emilia",["Émilia"]],
    ["JoJo's Bizarre Adventure","Comment s'appelle le Stand de Jotaro Kujo ?","Star Platinum",["Star Platinium"]],
    ["Berserk","Comment s'appelle le chef de la Troupe du Faucon ?","Griffith",["Griffis"]],
    ["Vinland Saga","Comment s'appelle le jeune héros guerrier, en quête de vengeance ?","Thorfinn",["Thorfin"]],
    ["Blue Lock","Comment s'appelle le héros attaquant qui débute dans le programme ?","Yoichi Isagi",["Isagi","Isagi Yoichi","Yoichi"]],
    ["Détective Conan","Comment s'appelle l'organisation criminelle qui a empoisonné Shinichi ?","Organisation des hommes en noir",["L'Organisation des hommes en noir","Les hommes en noir","Hommes en noir","Organisation noire"]],
    ["Yu-Gi-Oh!","Comment s'appelle le monstre signature de Seto Kaiba ?","Dragon blanc aux yeux bleus",["Blue-Eyes White Dragon","Dragon Blanc aux Yeux Bleus"]],
    ["Sailor Moon","Quelle guerrière représente l'eau et porte les cheveux bleus ?","Sailor Mercury",["Sailor Mercure","Mercure","Mercury","Ami Mizuno"]],
    ["One Piece","Comment s'appelle l'épée noire de Dracule Mihawk ?","Yoru",["Kokuto Yoru","Yoru Kokuto"]],
    ["Dragon Ball","Comment s'appelle le dieu de la destruction de l'Univers 7 ?","Beerus",["Bills","Biruzu"]],
    ["Bleach","Qui est le capitaine de la 10e division du Gotei 13 ?","Toshiro Hitsugaya",["Hitsugaya","Toshiro","Tôshirô Hitsugaya","Hitsugaya Toshiro"]],
    ["L'Attaque des Titans","Quel Titan Reiner Braun possède-t-il ?","Titan Cuirassé",["Cuirassé","Titan Armure","Armored Titan","Le Cuirassé"]],
    ["Fullmetal Alchemist","Quel homonculus représente l'envie ?","Envy",["Envie"]],
    ["My Hero Academia","Comment s'appelle l'Alter qui permet de voler les Alters des autres ?","All For One",["All for One","Tout pour un"]],
    ["Demon Slayer","Comment s'appelle le Pilier de la Flamme ?","Kyojuro Rengoku",["Rengoku","Kyojuro","Rengoku Kyojuro","Kyôjurô Rengoku"]],
    ["Jujutsu Kaisen","Comment s'appelle l'extension de domaine de Satoru Gojo ?","Vide infini",["Vide incommensurable","Infinite Void","Mukaryo Kusho","Le vide infini"]],
    ["Hunter x Hunter","Quel est le type de Nen de Gon ?","Renforcement",["Le Renforcement","Enhancer"]],
    ["Sword Art Online","Combien d'étages compte le château flottant d'Aincrad ?","100",["Cent"]],
    ["Tokyo Ghoul","Quelle organisation gouvernementale traque les goules ?","CCG",["Commission de Contre-Goules","Commission Contre Goules","Commission de contre goules"]],
    ["One Punch Man","Comment s'appelle l'organisation qui classe les héros par rang ?","Association des héros",["L'Association des héros","Hero Association","Association des Héros"]],
    ["Pokémon","Combien de Pokémon compte la première génération ?","151",["Cent cinquante et un"]],
    ["Chainsaw Man","Quel démon est Makima ?","Démon du Contrôle",["Diable du Contrôle","Contrôle","Control Devil","Le Démon du Contrôle","Démon du contrôle"]],
    ["Spy x Family","Comment s'appelle le chien d'Anya ?","Bond",["Bond Forger"]],
    ["Haikyu!!","Comment s'appelle le capitaine de Karasuno au début de l'histoire ?","Daichi Sawamura",["Daichi","Sawamura","Sawamura Daichi"]],
    ["Cowboy Bebop","Comment s'appelle le chien intelligent de l'équipage ?","Ein",[]],
    ["Neon Genesis Evangelion","Comment s'appelle la pilote de l'EVA-02 ?","Asuka Langley Soryu",["Asuka","Asuka Langley","Soryu Asuka Langley","Asuka Langley Sohryu","Shikinami Asuka Langley"]],
    ["Code Geass","Comment s'appelle le Knightmare Frame de Suzaku ?","Lancelot",["Le Lancelot"]],
    ["Steins;Gate","Quelle organisation scientifique est l'ennemie d'Okabe et surveille le monde ?","SERN",["Sern"]],
    ["Dr. Stone","Comment s'appelle le chef de l'Empire de la Force, rival de Senku ?","Tsukasa Shishio",["Tsukasa","Shishio Tsukasa","Shishio"]],
    ["Mob Psycho 100","Comment s'appelle l'organisation d'espers qui veut conquérir le monde ?","Claw",["Griffe","Les Griffes","Griffes","Claw Organization"]],
    ["Re:Zero","Comment s'appelle le pouvoir de Subaru qui le ramène dans le passé après sa mort ?","Retour par la mort",["Return by Death","Retour de la mort","Retour à la mort"]],
    ["JoJo's Bizarre Adventure","Comment s'appelle le Stand de Dio Brando ?","The World",["Za Warudo","Le Monde"]],
    ["Berserk","Comment s'appelle l'événement où Griffith sacrifie la Troupe du Faucon ?","L'Éclipse",["Éclipse","Eclipse","The Eclipse"]],
    ["Blue Lock","Comment s'appelle l'entraîneur à l'origine du projet ?","Jinpachi Ego",["Ego","Ego Jinpachi"]],
    ["Détective Conan","Quel est le vrai nom d'Ai Haibara ?","Shiho Miyano",["Shiho","Miyano Shiho","Sherry"]],
    ["Yu-Gi-Oh!","Comment s'appelle le pharaon dont l'esprit habite le Puzzle du Millenium ?","Atem",["Yami Yugi","Atem Yami Yugi","Pharaon Atem"]],
    ["Sailor Moon","Quel est le vrai nom de Tuxedo Mask ?","Mamoru Chiba",["Mamoru","Chiba Mamoru","Endymion","Darien Shields"]],
    ["Naruto","Quelle technique de scellement Minato utilise-t-il, au prix de sa vie, contre Kurama ?","Shiki Fujin",["Shiki Fuin","Sceau du dieu de la mort","Sceau du Faucheur","Sceau de la mort","Dead Demon Consuming Seal","Reaper Death Seal"]],
    ["Death Note","Comment s'appelle l'orphelinat où ont grandi Near et Mello ?","Wammy's House",["Wammy House","Wammys House","Maison de Wammy","Wammy's"]],
    ["Fairy Tail","Comment s'appelle le premier maître de la guilde ?","Mavis Vermillion",["Mavis","Mavis Vermilion"]],
    ["Black Clover","Quel est le nom du démon qui vit dans le grimoire d'Asta ?","Liebe",[]],
    ["Vinland Saga","Comment s'appelle le père de Thorfinn ?","Thors",["Thors Snorresson"]],
    ["One Piece","Comment s'appelle le navire de Gol D. Roger ?","Oro Jackson",["Le Oro Jackson"]],
    ["Dragon Ball","Comment s'appelle le père de Broly ?","Paragus",["Paragas"]],
    ["Bleach","Comment s'appelle le Bankai de Byakuya Kuchiki ?","Senbonzakura Kageyoshi",["Kageyoshi"]],
    ["L'Attaque des Titans","Quel Titan possède Pieck ?","Titan Charrette",["Charrette","Cart Titan","Le Titan Charrette"]],
    ["Fullmetal Alchemist","Comment s'appelle le village natal des frères Elric ?","Resembool",["Rizenbul"]],
    ["My Hero Academia","Comment s'appelle le tout premier détenteur de One For All ?","Yoichi Isoya",["Isoya","Isoya Yoichi"]],
    ["Demon Slayer","Comment s'appelle le tout premier utilisateur du Souffle du Soleil ?","Yoriichi Tsugikuni",["Yoriichi","Tsugikuni Yoriichi"]],
    ["Jujutsu Kaisen","Quelle est la technique innée de Megumi Fushiguro ?","Technique des Dix Ombres",["Dix Ombres","Les Dix Ombres","Ten Shadows"]],
    ["Hunter x Hunter","Comment s'appelle le roi des Fourmis Chimères ?","Meruem",["Meruemu"]],
    ["Sword Art Online","Comment s'appelle le boss du 75e étage d'Aincrad ?","The Skull Reaper",["Skull Reaper","Le Skull Reaper"]],
    ["Tokyo Ghoul","Quel enquêteur du CCG est surnommé le « Dieu de la mort » ?","Kishou Arima",["Arima","Arima Kishou","Kisho Arima","Kishô Arima"]],
    ["Pokémon","Comment s'appelle le professeur Pokémon de la région de Johto ?","Professeur Orme",["Orme","Prof Orme","Professeur Elm","Elm"]],
    ["Spy x Family","Comment s'appelle le pays rival de Westalis ?","Ostania",[]],
    ["Haikyu!!","Quel numéro de maillot porte Hinata chez les Karasuno ?","10",["Dix","Numéro 10"]],
    ["Cowboy Bebop","Comment s'appelle la femme que Spike aimait ?","Julia",[]],
    ["Neon Genesis Evangelion","Comment s'appelle le premier Ange qui attaque Tokyo-3 dans la série ?","Sachiel",[]],
    ["Code Geass","Comment s'appelle le Knightmare Frame de Kallen ?","Guren",["Guren Mk-II","Guren Mark II","Guren Mk2","Guren Nishiki"]],
    ["Steins;Gate","Quel vieil ordinateur Okabe cherche-t-il désespérément ?","IBN 5100",["IBN5100","IBM 5100"]],
    ["Mob Psycho 100","Comment s'appelle le chef de l'organisation Claw ?","Toichiro Suzuki",["Suzuki","Toichirô Suzuki","Suzuki Toichiro"]],
    ["Re:Zero","Quelle sorcière est la Sorcière de l'Avarice ?","Échidna",["Echidna"]],
    ["JoJo's Bizarre Adventure","Comment s'appelle le Stand de Jolyne Cujoh ?","Stone Free",[]],
    ["Berserk","Comment s'appelle l'immense épée de Guts ?","Dragonslayer",["Dragon Slayer","Tueur de dragons","Le Tueur de dragons"]],
    ["Blue Lock","Dans quelle équipe Isagi est-il placé lors de la première sélection ?","Équipe Z",["Team Z","Equipe Z","L'équipe Z"]],
    ["Détective Conan","Quel est le nom de code de Shiho Miyano dans l'Organisation ?","Sherry",[]],
    ["Yu-Gi-Oh!","Comment s'appelle le créateur du jeu Duel de Monstres ?","Maximillion Pegasus",["Pegasus","Maximilian Pegasus","Maximillion J. Pegasus"]],
    ["Sailor Moon","Quelle guerrière garde la porte du temps ?","Sailor Pluton",["Sailor Pluto","Pluton","Pluto","Setsuna Meioh","Setsuna"]]
  ],
  eleve: [
    ["Naruto","Pourquoi Itachi a-t-il massacré le clan Uchiwa ?","Pour empêcher un coup d'État du clan et une guerre civile, sur ordre secret des dirigeants de Konoha, en épargnant Sasuke.",[],["empêcher un coup d'État ou une guerre civile","sur ordre secret de Konoha"]],
    ["Death Note","Pourquoi L a-t-il organisé l'émission télévisée avec Lind L. Tailor ?","Pour localiser Kira dans la région du Kantô et vérifier qu'il tue avec un visage et un nom.",[],["localiser Kira dans la région du Kantô"]],
    ["L'Attaque des Titans","Pourquoi Ymir Fritz est-elle restée soumise à la lignée royale pendant 2 000 ans ?","Par amour pour le roi Fritz, qui l'avait pourtant asservie.",[],["son amour pour le roi Fritz"]],
    ["Hunter x Hunter","Quelle condition mortelle Kurapika s'impose-t-il pour renforcer sa Chaîne du Jugement ?","S'il l'utilise sur quelqu'un qui n'est pas membre de la Brigade fantôme, il meurt.",[],["il meurt s'il l'utilise sur un non-membre de la Brigade fantôme"]],
    ["Demon Slayer","Pourquoi Muzan cherche-t-il la fleur araignée bleue ?","Pour se débarrasser de sa faiblesse au soleil et devenir immortel.",[],["vaincre sa faiblesse au soleil"]],
    ["Jujutsu Kaisen","Pourquoi Gojo a-t-il été scellé pendant l'incident de Shibuya ?","Kenjaku l'a piégé dans le Royaume carcéral pour écarter le sorcier le plus puissant de son plan.",[],["piège de Kenjaku dans le Royaume carcéral","écarter le sorcier le plus puissant"]],
    ["One Piece","Pourquoi Ace a-t-il quitté l'équipage de Barbe Blanche ?","Pour traquer Barbe Noire, qui avait tué son camarade Satch, commandant de Barbe Blanche.",[],["traquer Barbe Noire","Barbe Noire a tué Satch"]],
    ["Bleach","Pourquoi Aizen a-t-il trahi la Soul Society ?","Pour renverser le Roi des Âmes et prendre sa place afin de régner sur le monde.",[],["renverser le Roi des Âmes","prendre sa place"]],
    ["Code Geass","Pourquoi Lelouch a-t-il orchestré le « Zero Requiem » ?","Pour devenir l'ennemi du monde puis se faire tuer par Zero, afin d'unir l'humanité dans la paix.",[],["devenir l'ennemi de tous","mourir pour unir le monde"]],
    ["Neon Genesis Evangelion","Pourquoi Gendo Ikari mène-t-il le Projet de complémentarité de l'humanité ?","Pour retrouver sa femme Yui, disparue.",[],["retrouver Yui"]],
    ["Vinland Saga","Pourquoi Thorfinn rejoint-il la bande d'Askeladd ?","Pour le défier en duel et venger son père Thors.",[],["défier Askeladd en duel","venger Thors"]],
    ["Berserk","Pourquoi Griffith sacrifie-t-il la Troupe du Faucon ?","Pour renaître en Femto, membre de la Main de Dieu, et réaliser son rêve d'un royaume.",[],["devenir Femto / rejoindre la Main de Dieu","réaliser son rêve de royaume"]],
    ["Re:Zero","Pourquoi Subaru ne peut-il pas révéler à autrui son pouvoir de retour par la mort ?","Parce que la Sorcière de l'Envie lui serre le cœur dès qu'il essaie.",[],["la Sorcière de l'Envie l'en empêche","elle lui serre le cœur"]],
    ["Spy x Family","Pourquoi Loid doit-il se rapprocher de Donovan Desmond ?","Pour éviter une guerre entre Westalis et Ostania.",[],["éviter une guerre entre Westalis et Ostania"]],
    ["Blue Lock","Dans quel but le projet Blue Lock a-t-il été créé ?","Former l'attaquant le plus égoïste du monde pour que le Japon gagne la Coupe du monde.",[],["former l'attaquant le plus égoïste","gagner la Coupe du monde"]],
    ["Dr. Stone","Comment Senku est-il resté conscient pendant 3 700 ans ?","En comptant les secondes sans s'arrêter.",[],["il a compté les secondes"]],
    ["Fullmetal Alchemist","Pourquoi la transmutation humaine des frères Elric a-t-elle échoué ?","Ramener un mort est un tabou : la Vérité a pris en échange une partie de leur corps.",[],["ramener un mort est impossible ou tabou","la Vérité prélève un prix"]],
    ["Steins;Gate","Pourquoi Okabe garde-t-il ses souvenirs quand la ligne temporelle change ?","Grâce à son pouvoir, le Reading Steiner.",[],["Reading Steiner"]],
    ["Sword Art Online","Pourquoi Kirito est-il le seul à manier deux épées dans Aincrad ?","Parce qu'il a obtenu la compétence unique « Dual Blades », donnée au joueur aux réflexes les plus rapides.",[],["compétence unique Dual Blades","réflexes les plus rapides"]]
  ]
};

const QUIZ_BANK_CG = {
  facile: [
    ["Quelle est la capitale de l'Italie ?","Rome",[]],
    ["Quelle planète est la plus proche du Soleil ?","Mercure",[]],
    ["Combien de jours compte une année non bissextile ?","365",[]],
    ["Quel est le plus grand océan du monde ?","Océan Pacifique",["Pacifique","Le Pacifique"]],
    ["Quel animal est surnommé le « roi des animaux » ?","Le lion",["Lion"]],
    ["Dans quel pays se trouve la tour Eiffel ?","France",["La France"]],
    ["Quel gaz les humains respirent-ils pour vivre ?","Oxygène",["L'oxygène","O2"]],
    ["Combien de côtés a un hexagone ?","6",["Six"]],
    ["Quelle est la langue la plus parlée au Brésil ?","Portugais",["Le portugais"]],
    ["Quelle est la formule chimique de l'eau ?","H2O",[]],
    ["Quel est le plus grand mammifère du monde ?","Baleine bleue",["La baleine bleue"]],
    ["Quel pays a pour capitale Tokyo ?","Japon",["Le Japon"]],
    ["Quelle est la capitale de l'Espagne ?","Madrid",[]],
    ["Combien y a-t-il de jours dans une semaine ?","7",["Sept"]],
    ["Quelle couleur obtient-on en mélangeant du bleu et du jaune ?","Vert",["Le vert","Du vert"]],
    ["Comment s'appelle notre galaxie ?","La Voie lactée",["Voie lactée","Voie lactee","Milky Way"]],
    ["Combien de pattes a une araignée ?","8",["Huit"]],
    ["Quel fruit jaune et courbé est adoré des singes ?","Banane",["La banane"]],
    ["Quelle est la capitale de l'Allemagne ?","Berlin",[]],
    ["Quel est le plus grand continent du monde ?","Asie",["L'Asie"]],
    ["Combien y a-t-il de mois dans une année ?","12",["Douze"]],
    ["Quel instrument de musique a 88 touches ?","Piano",["Le piano"]],
    ["Quelle est la capitale des États-Unis ?","Washington",["Washington D.C.","Washington DC"]],
    ["Comment s'appelle le satellite naturel de la Terre ?","La Lune",["Lune"]],
    ["Quel est l'animal terrestre le plus rapide ?","Guépard",["Le guépard","Guepard"]],
    ["Combien de joueurs composent une équipe de football sur le terrain ?","11",["Onze"]],
    ["Comment s'appelle le liquide rouge qui circule dans notre corps ?","Le sang",["Sang"]],
    ["Dans quel pays se trouvent les pyramides de Gizeh ?","Égypte",["Egypte","L'Égypte"]],
    ["Quelle est la capitale du Royaume-Uni ?","Londres",[]],
    ["Quel est le plus grand désert chaud du monde ?","Sahara",["Le Sahara"]],
    ["Quelle planète est surnommée la planète rouge ?","Mars",[]],
    ["Quelle saison suit l'été ?","Automne",["L'automne"]],
    ["Quel animal de la savane a un très long cou ?","Girafe",["La girafe"]],
    ["Quel pays a la forme d'une botte ?","Italie",["L'Italie"]]
  ],
  moyen: [
    ["Quelle est la capitale de l'Australie ?","Canberra",[]],
    ["En quelle année le mur de Berlin est-il tombé ?","1989",[]],
    ["Quel est le symbole chimique de l'or ?","Au",[]],
    ["Qui a peint La Joconde ?","Léonard de Vinci",["Vinci","De Vinci","Leonardo da Vinci","Da Vinci"]],
    ["Quel est le plus petit pays du monde par sa superficie ?","Vatican",["Le Vatican","Cité du Vatican","État de la Cité du Vatican"]],
    ["Quelle est la capitale du Canada ?","Ottawa",[]],
    ["Quel fleuve traverse Paris ?","La Seine",["Seine"]],
    ["Quel scientifique a découvert la pénicilline en 1928 ?","Alexander Fleming",["Fleming"]],
    ["Combien d'os compte le squelette d'un adulte ?","206",[]],
    ["Quel est le plus long fleuve d'Afrique ?","Le Nil",["Nil"]],
    ["Quelle est la plus haute montagne d'Afrique ?","Kilimandjaro",["Kilimanjaro","Mont Kilimandjaro"]],
    ["En quelle année a débuté la Première Guerre mondiale ?","1914",[]],
    ["Quelle est la capitale du Brésil ?","Brasilia",["Brasília"]],
    ["Qui a écrit « Les Misérables » ?","Victor Hugo",["Hugo"]],
    ["Quel est le plus grand pays du monde par sa superficie ?","Russie",["La Russie"]],
    ["Dans quelle ville se trouve la statue de la Liberté ?","New York",["New York City","NYC"]],
    ["Qui a atteint l'Amérique en 1492 pour le compte de l'Espagne ?","Christophe Colomb",["Colomb"]],
    ["Quel élément chimique a pour symbole Fe ?","Fer",["Le fer"]],
    ["Quelle est la capitale de la Turquie ?","Ankara",[]],
    ["Quel compositeur a écrit la Neuvième Symphonie avec l'Ode à la joie ?","Ludwig van Beethoven",["Beethoven"]],
    ["Dans quelle ville se trouve le Colisée ?","Rome",[]],
    ["Quel est le plus grand organe du corps humain ?","La peau",["Peau"]],
    ["Quelle est la monnaie du Japon ?","Yen",["Le yen"]],
    ["Combien de joueurs d'une équipe de basket sont sur le terrain ?","5",["Cinq"]],
    ["Quel océan borde la côte ouest de l'Afrique ?","Océan Atlantique",["Atlantique","L'Atlantique"]],
    ["Qui a écrit « Roméo et Juliette » ?","William Shakespeare",["Shakespeare"]],
    ["Quel est le plus petit nombre premier ?","2",["Deux"]],
    ["En quelle année l'homme a-t-il marché sur la Lune pour la première fois ?","1969",[]],
    ["Quelle est la capitale de l'Argentine ?","Buenos Aires",[]],
    ["Quelle est la plus grande planète du système solaire ?","Jupiter",[]],
    ["Quel physicien est célèbre pour sa théorie de la relativité ?","Albert Einstein",["Einstein"]],
    ["Quel pays a pour capitale Nairobi ?","Kenya",["Le Kenya"]],
    ["Qui a été le premier président des États-Unis ?","George Washington",["Washington"]],
    ["Quelle est la capitale de la Suisse ?","Berne",["Bern"]],
    ["Quel est l'élément chimique le plus abondant dans l'univers ?","Hydrogène",["L'hydrogène"]],
    ["Quel empereur romain a fait de Byzance sa nouvelle capitale en 330 ?","Constantin",["Constantin Ier","Constantin le Grand"]],
    ["Quel homme d'État prussien est le principal artisan de l'unification allemande de 1871 ?","Otto von Bismarck",["Bismarck"]],
    ["Quel est le lac le plus profond du monde ?","Lac Baïkal",["Baïkal","Baikal"]],
    ["Quelle est la capitale de la Mongolie ?","Oulan-Bator",["Ulaanbaatar","Ulan Bator"]],
    ["Qui a écrit le recueil « Les Fleurs du mal » ?","Charles Baudelaire",["Baudelaire"]],
    ["Quel détroit sépare l'Asie de l'Amérique du Nord ?","Détroit de Béring",["Béring","Bering","Détroit de Bering"]],
    ["Qui a écrit « Le Capital », publié en 1867 ?","Karl Marx",["Marx"]],
    ["Quelle est la formule chimique du sel de table ?","NaCl",["Chlorure de sodium"]],
    ["Quel poète grec est l'auteur de « L'Odyssée » ?","Homère",["Homere"]],
    ["Quel est le plus long fleuve d'Europe ?","La Volga",["Volga"]],
    ["Quelle est la capitale du Pérou ?","Lima",[]],
    ["Quel est le plus petit os du corps humain ?","Étrier",["L'étrier","Etrier"]],
    ["Quel peintre a réalisé « Guernica » ?","Pablo Picasso",["Picasso"]],
    ["En quelle année la Révolution française a-t-elle commencé ?","1789",[]],
    ["Quelle est la plus grande île du monde ?","Groenland",["Le Groenland"]],
    ["Quelle bataille de 1815 a marqué la défaite finale de Napoléon ?","Waterloo",["La bataille de Waterloo"]],
    ["Quel est le symbole chimique du sodium ?","Na",[]],
    ["Quel écrivain britannique a écrit « 1984 » ?","George Orwell",["Orwell"]],
    ["Quelle est la capitale de la Nouvelle-Zélande ?","Wellington",[]],
    ["Quel compositeur a écrit « Les Quatre Saisons » ?","Antonio Vivaldi",["Vivaldi"]],
    ["Quelle est la capitale du Maroc ?","Rabat",[]],
    ["Quel empire était dirigé par Gengis Khan ?","Empire mongol",["Mongol","L'empire mongol","Les Mongols"]],
    ["Comment s'appelle le dieu grec de la mer ?","Poséidon",["Poseidon"]],
    ["Quel métal est liquide à température ambiante ?","Mercure",["Le mercure"]],
    ["Quel peintre a réalisé « La Nuit étoilée » ?","Vincent van Gogh",["Van Gogh"]],
    ["Quelle est la capitale de la Colombie ?","Bogota",["Bogotá"]],
    ["Quel naturaliste a formulé la théorie de l'évolution par sélection naturelle ?","Charles Darwin",["Darwin"]],
    ["Quel philosophe grec a été le précepteur d'Alexandre le Grand ?","Aristote",[]]
  ],
  eleve: [
    ["Quel traité de 1648 a mis fin à la guerre de Trente Ans ?","Traité de Westphalie",["Westphalie","Paix de Westphalie","Traités de Westphalie"]],
    ["Quel mathématicien a démontré le dernier théorème de Fermat ?","Andrew Wiles",["Wiles"]],
    ["Quel physicien a découvert l'électron en 1897 ?","Joseph John Thomson",["J. J. Thomson","Thomson"]],
    ["Quel physicien a découvert la radioactivité en 1896 ?","Henri Becquerel",["Becquerel"]],
    ["Quel est le plus grand lac d'eau douce du monde par sa superficie ?","Lac Supérieur",["Superior","Lac Superieur","Lac Superior"]],
    ["Quel traité de 1494 a partagé le Nouveau Monde entre l'Espagne et le Portugal ?","Traité de Tordesillas",["Tordesillas","Le traité de Tordesillas"]],
    ["Quel mathématicien suisse a résolu le problème des sept ponts de Königsberg ?","Leonhard Euler",["Euler","Léonard Euler"]],
    ["Quel est le plus grand satellite naturel de Neptune ?","Triton",[]],
    ["Quel élément chimique a pour symbole W ?","Tungstène",["Le tungstène","Wolfram"]],
    ["Quel élément chimique a pour symbole Sn ?","Étain",["Etain","L'étain"]],
    ["Quelle bataille de 1066 a vu Guillaume le Conquérant vaincre le roi Harold ?","Hastings",["Bataille d'Hastings","La bataille d'Hastings"]],
    ["Quelle bataille navale de 1805 a vu Nelson détruire la flotte franco-espagnole ?","Trafalgar",["Bataille de Trafalgar","La bataille de Trafalgar"]],
    ["Qui a écrit « Ainsi parlait Zarathoustra » ?","Friedrich Nietzsche",["Nietzsche"]],
    ["Quel peintre a réalisé « La Persistance de la mémoire » ?","Salvador Dalí",["Dalí","Dali","Salvador Dali"]],
    ["Quel compositeur russe a écrit « Le Sacre du printemps » ?","Igor Stravinsky",["Stravinsky","Stravinski","Igor Stravinski"]],
    ["Quelle est la capitale du Bhoutan ?","Thimphou",["Thimphu"]],
    ["Quel est le plus long fleuve d'Asie ?","Yangtsé",["Yang-tsé","Yangzi","Yangtze","Fleuve Bleu","Chang Jiang","Le Yangtsé"]],
    ["Quel philosophe allemand a écrit « Critique de la raison pure » ?","Emmanuel Kant",["Kant"]],
    ["Quel astronome allemand a énoncé les trois lois du mouvement des planètes ?","Johannes Kepler",["Kepler","Képler"]],
    ["Quel chimiste russe a conçu le tableau périodique des éléments ?","Dmitri Mendeleïev",["Mendeleïev","Mendeleiev","Mendeleev","Dmitri Mendeleev"]],
    ["Quelle est la formule chimique de l'acide sulfurique ?","H2SO4",[]],
    ["Quelle a été la première femme dans l'espace ?","Valentina Terechkova",["Terechkova","Tereshkova","Valentina Tereshkova"]],
    ["Quel traité de 1713 a mis fin à la guerre de Succession d'Espagne ?","Traité d'Utrecht",["Utrecht","Le traité d'Utrecht","Paix d'Utrecht"]],
    ["Quel est le plus grand désert du monde, toutes catégories confondues ?","Antarctique",["L'Antarctique"]],
    ["Quelle est la plus haute montagne d'Amérique du Sud ?","Aconcagua",["L'Aconcagua","Mont Aconcagua"]],
    ["Quelle est la capitale de la Slovaquie ?","Bratislava",["Presbourg"]],
    ["Quelle est la capitale de l'Ouzbékistan ?","Tachkent",["Tashkent"]],
    ["Quel écrivain colombien a écrit « Cent ans de solitude » ?","Gabriel García Márquez",["García Márquez","Garcia Marquez","Gabriel Garcia Marquez","Márquez","Marquez"]],
    ["Quel écrivain russe a écrit « Les Frères Karamazov » ?","Fiodor Dostoïevski",["Dostoïevski","Dostoievski","Dostoevsky","Fyodor Dostoevsky"]],
    ["Quel fleuve traverse la ville de Bagdad ?","Le Tigre",["Tigre"]],
    ["Quel est le plus petit pays d'Afrique par sa superficie ?","Seychelles",["Les Seychelles"]],
    ["Quel est le plus long fleuve d'Afrique de l'Ouest ?","Le Niger",["Niger"]],
    ["Quel peuple a fondé la ville de Carthage ?","Les Phéniciens",["Phéniciens","Phéniciens"]],
    ["En quelle année a eu lieu la catastrophe nucléaire de Tchernobyl ?","1986",[]],
    ["Pourquoi la Première Guerre mondiale a-t-elle éclaté en 1914 ?","À la suite de l'assassinat de l'archiduc François-Ferdinand à Sarajevo, qui a déclenché le jeu des alliances.",[],["assassinat de l'archiduc François-Ferdinand","système d'alliances"]],
    ["Pourquoi le ciel est-il bleu ?","Parce que l'atmosphère diffuse davantage la lumière bleue du Soleil (diffusion de Rayleigh).",[],["diffusion de la lumière bleue par l'atmosphère"]],
    ["Pourquoi la Lune montre-t-elle toujours la même face à la Terre ?","Parce que sa rotation sur elle-même dure autant que sa révolution autour de la Terre (rotation synchrone).",[],["rotation synchrone","même durée de rotation et de révolution"]],
    ["Pourquoi y a-t-il des saisons sur Terre ?","À cause de l'inclinaison de l'axe de rotation de la Terre, et non de la distance au Soleil.",[],["inclinaison de l'axe de la Terre"]],
    ["Pourquoi un bateau en acier flotte-t-il ?","À cause de la poussée d'Archimède : il déplace un volume d'eau dont le poids égale le sien.",[],["poussée d'Archimède"]],
    ["Pourquoi le mur de Berlin a-t-il été construit en 1961 ?","Pour empêcher les Allemands de l'Est de fuir vers Berlin-Ouest.",[],["empêcher la fuite des Allemands de l'Est vers l'Ouest"]],
    ["Pourquoi Galilée a-t-il été condamné par l'Église en 1633 ?","Pour avoir défendu l'héliocentrisme : la Terre tourne autour du Soleil.",[],["défense de l'héliocentrisme"]],
    ["Pourquoi l'eau de mer est-elle salée ?","Parce que l'érosion et les rivières apportent des sels minéraux à l'océan, qui s'y accumulent quand l'eau s'évapore.",[],["sels minéraux apportés par l'érosion et les rivières","l'évaporation laisse les sels"]]
  ]
};

function buildBankQuestion(category, row) {
  const multivers = category === 'multivers';
  const univers = multivers ? row[0] : '';
  const question = multivers ? row[1] : row[0];
  const answer = multivers ? row[2] : row[1];
  const alts = (multivers ? row[3] : row[2]) || [];
  const keypoints = (multivers ? row[4] : row[3]) || [];

  return {
    type: 'text',
    answerType: keypoints.length ? 'explication' : 'court',
    person: false,
    univers,
    question,
    answer,
    alts,
    keypoints,
    histKeys: [{ key: `q:${normalizeLoose(question)}`, label: question }]
  };
}

function bankQuestionTexts(category, level) {
  const bank = (category === 'multivers' ? QUIZ_BANK_MULTIVERS : QUIZ_BANK_CG)[level] || [];
  return bank.map(row => (category === 'multivers' ? row[1] : row[0]));
}

// Choisit EXACTEMENT le nombre de questions demandé :
// 1) banque vérifiée à la main  2) réserve générée et relue par l'IA en arrière-plan
// 3) si trop de questions déjà posées, génération en direct de questions INÉDITES (45 s maximum)
// Une seule question par univers pour Multivers.
async function prepareBankQuizQuestions(session, notify = null) {
  const category = session.category;
  const level = session.level || 'moyen';
  const bank = (category === 'multivers' ? QUIZ_BANK_MULTIVERS : QUIZ_BANK_CG)[level] || [];
  const history = await loadQuizHistory(category);

  markQuizReserveDemand(category, level).catch(() => {});

  const fromBank = bank.map(row => buildBankQuestion(category, row));
  const fromReserve = [];
  if (!quizAiDisabled()) {
    for (const row of await quizReserveRows(category, level)) {
      try {
        const q = JSON.parse(String(row.payload));
        if (q?.question && q?.answer) fromReserve.push(q);
      } catch {}
    }
  }

  const keyOf = q => `q:${normalizeLoose(q.question)}`;
  const freshMemo = new Map();
  const isFresh = q => {
    if (freshMemo.has(q)) return freshMemo.get(q);
    const fresh = !history.keys.has(keyOf(q)) && !(category === 'cg' && isRepeatedCgQuestion(history, q));
    freshMemo.set(q, fresh);
    return fresh;
  };
  const askedAt = q => history.times?.get(keyOf(q)) || 0;

  // Dernière fois qu'un univers a été interrogé : les univers jamais ou le moins récemment utilisés passent d'abord
  const universeLast = new Map();
  for (const q of [...fromBank, ...fromReserve]) {
    const t = askedAt(q);
    const u = normalizeLoose(q.univers || '');
    if (u && t > (universeLast.get(u) || 0)) universeLast.set(u, t);
  }
  const byUniverseRotation = list =>
    shuffleInPlace([...list]).sort(
      (a, b) => (universeLast.get(normalizeLoose(a.univers || '')) || 0) - (universeLast.get(normalizeLoose(b.univers || '')) || 0)
    );

  // Ne jamais remettre une question déjà posée dans la sélection normale.
  // L'historique est persistant dans Turso : les questions épuisées sont remplacées
  // par une génération IA plutôt que recyclées en boucle.
  const build = extra => [
    ...extra.filter(isFresh),
    ...byUniverseRotation([...fromBank, ...fromReserve].filter(isFresh))
  ];

  const pick = candidates => {
    const picked = [];
    const usedUnivers = new Set();
    const usedAnswers = new Set();
    const usedQuestions = new Set();
    const pickedTokenSets = [];

    for (const q of candidates) {
      if (picked.length >= session.total) break;
      const topic = normalizeLoose(q.univers || '');
      const answerKey = normalizeLoose(q.answer);
      const questionKey = normalizeLoose(q.question);
      if (category === 'multivers' && topic && usedUnivers.has(topic)) continue;
      if (usedAnswers.has(answerKey) || usedQuestions.has(questionKey)) continue;
      if (category === 'cg' && isNearDuplicateQuestion(q.question, pickedTokenSets)) continue;
      if (category === 'cg') pickedTokenSets.push(quizTokenSet(q.question));
      usedUnivers.add(topic);
      usedAnswers.add(answerKey);
      usedQuestions.add(questionKey);
      picked.push(q);
    }
    return picked;
  };

  let picked = pick(build([]));
  const freshCount = picked.filter(isFresh).length;

  if (freshCount < session.total && !quizAiDisabled()) {
    const missing = session.total - freshCount;
    if (notify) {
      await notify(`⏳ Je prépare ${missing} question${missing > 1 ? 's' : ''} inédite${missing > 1 ? 's' : ''}, un instant...`);
    }

    quizLiveGenerations++;
    try {
      const live = await generateTextQuizQuestions(category, missing, level, null, {
        budgetMs: 45000,
        exclude: [...fromBank, ...fromReserve].map(q => q.question)
      });
      if (live.length) picked = pick(build(live));
    } catch (error) {
      logger.warn({ error: error?.message }, 'Quiz : génération en direct impossible ; les questions déjà posées restent exclues.');
    } finally {
      quizLiveGenerations--;
    }
  }

  return shuffleInPlace(picked);
}

// ─── QUESTIONS GÉNÉRÉES PAR L'IA : génération + double relecture ───
// Gemini écrit les questions (Groq en secours). Une AUTRE IA y répond à l'aveugle, puis un juge vérifie :
// réponse exacte, question claire, bon univers, bon niveau. Tout ce qui est douteux est jeté.

const QUIZ_MULTIVERS_UNIVERSES = [
  'Naruto', 'Boruto', 'One Piece', 'Dragon Ball', 'Dragon Ball Z', 'Bleach', "L'Attaque des Titans", 'Death Note',
  'Fullmetal Alchemist', 'My Hero Academia', 'Demon Slayer', 'Jujutsu Kaisen', 'Hunter x Hunter', 'Fairy Tail',
  'Sword Art Online', 'Tokyo Ghoul', 'One Punch Man', 'Pokémon', 'Chainsaw Man', 'Spy x Family', 'Haikyu!!',
  'Black Clover', 'Cowboy Bebop', 'Neon Genesis Evangelion', 'Code Geass', 'Steins;Gate', 'Dr. Stone',
  'Mob Psycho 100', 'Re:Zero', "JoJo's Bizarre Adventure", 'Berserk', 'Vinland Saga', 'Blue Lock', 'Détective Conan',
  'Yu-Gi-Oh!', 'Sailor Moon', 'Gintama', 'Fruits Basket', 'Assassination Classroom', 'Soul Eater',
  'Seven Deadly Sins', 'Fire Force', 'Dandadan', 'Frieren', 'Kaguya-sama', 'Oshi no Ko', 'Solo Leveling',
  'Tower of God', 'The God of High School', 'Toradora', 'Clannad', 'Your Name', 'Le Voyage de Chihiro',
  'Princesse Mononoké', 'Monster', 'Death Parade', 'Parasyte', 'Hellsing', 'Trigun', 'Samurai Champloo',
  'Kenshin le vagabond', 'Yu Yu Hakusho', 'Les Chevaliers du Zodiaque', 'Olive et Tom', 'Slam Dunk', 'Hajime no Ippo',
  'Gundam', 'Digimon', 'Fate/stay night', 'Made in Abyss', 'Violet Evergarden', 'Akame ga Kill', 'No Game No Life',
  'Overlord', 'Moi, quand je me réincarne en Slime', 'Konosuba', 'Mashle', 'Kaiju No. 8', 'The Promised Neverland',
  'Classroom of the Elite', 'Bocchi the Rock!', "Hell's Paradise", 'Noragami', 'Blue Exorcist', 'D.Gray-man',
  'Attack on Titan: Junior High', 'Nana', 'Ouran High School Host Club', 'Mushoku Tensei', 'Vivy: Fluorite Eye\'s Song'
];

const QUIZ_CG_TOPICS = [
  'géographie (pays, capitales, fleuves, montagnes)', "histoire de France", "histoire du monde",
  'sciences (physique, chimie)', 'corps humain et santé', 'nature et animaux', 'astronomie et espace',
  'littérature et auteurs', 'peinture et arts', 'musique classique et instruments', 'cinéma et grands réalisateurs',
  'sport (règles et grandes compétitions)', 'mythologie grecque et romaine', 'langue française et expressions',
  'inventions et inventeurs', "histoire de l'informatique et de la technologie", 'gastronomie du monde',
  'monuments et architecture', 'civilisations anciennes et religions', 'mathématiques (notions simples)',
  "Afrique de l'Ouest : pays, histoire et culture", "Afrique : géographie et personnages historiques"
];

// Angles de questions sur le SCÉNARIO (tirés au hasard pour varier les questions d'un même lot)
const QUIZ_SCENARIO_ANGLES = [
  "le point de départ de l'histoire et ce qui lance l'intrigue",
  "le but ou le rêve d'un personnage et ce qui le motive",
  "la cause d'un événement important du scénario",
  "la conséquence d'un combat, d'une décision ou d'une trahison",
  "le déroulement d'un arc (qui fait quoi, dans quel ordre)",
  "le rôle d'un personnage secondaire dans l'intrigue",
  "le plan, le piège ou la stratégie d'un antagoniste",
  "une règle du monde ou le fonctionnement d'un pouvoir, utile à l'histoire",
  "le lien entre deux personnages (rivalité, promesse, lien familial)",
  "un tournant ou une révélation marquante de l'histoire"
];

// Ce que doit viser la question Multivers selon le niveau (ligne ajoutée aux critères de qualité)
function quizMultiversFocus(level) {
  if (level === 'facile') {
    return "porter sur un NOM ou un FAIT connu de tous les fans (personnage important, technique signature, titre ou rôle d'un personnage), avec une réponse courte et évidente pour un fan ;";
  }
  if (level === 'eleve') {
    return `porter sur le SCÉNARIO en profondeur (intrigue, motivations, plans, causes et conséquences), jamais sur un simple nom ; varie l'angle d'une question à l'autre, par exemple : ${shuffleInPlace([...QUIZ_SCENARIO_ANGLES]).slice(0, 4).join(' ; ')} ;`;
  }
  if (level === 'intermediaire') {
    return "porter sur un fait PRÉCIS et pointu de l'histoire (événement d'un arc, origine d'un personnage ou d'un objet, personnage secondaire important), avec une réponse courte, SANS question de compréhension ;";
  }
  return "porter sur le FONCTIONNEMENT ou l'origine d'un pouvoir, d'une technique ou d'une particularité de personnage (le « grâce à quoi / comment »), avec une réponse courte (un nom ou un terme précis), plus profond qu'une simple question de nom ;";
}

function quizLevelInstruction(category, level) {
  if (category === 'multivers') {
    if (level === 'facile') {
      return "FACILE : question simple sur un NOM ou un FAIT que tout fan connaît (héros, personnage important, technique signature, titre ou rôle d'un personnage). Réponse courte, sans réfléchir pour un fan. Exemples de difficulté (ne les reprends pas) : « Comment se nomme le 5e Hokage ? », « Quelle est la technique signature de Goku ? »";
    }
    if (level === 'eleve') {
      return "DIFFICILE — SCÉNARIO POUSSÉ (réservé aux fans experts) : questions de COMPRÉHENSION PROFONDE du scénario : les motivations exactes d'un personnage, le but précis d'un plan, la cause ou la conséquence d'un événement (« Pourquoi... ? », « Dans quel but... ? », « Selon [personnage], pourquoi... ? »). INTERDIT : les noms et les faits que tout fan connaît (héros, méchant principal, technique ou lieu célèbre), les questions de simple nom. Si un fan moyen peut répondre sans réfléchir, la question est TROP FACILE. Exemple de difficulté (ne le reprends pas) : « Selon Tengen, pourquoi Kenjaku a-t-il organisé la traque meurtrière ? »";
    }
    if (level === 'intermediaire') {
      return "INTERMÉDIAIRE : question précise de fan assidu, plus pointue que le niveau moyen : un événement précis d'un arc (qui a fait quoi), l'origine d'un personnage, d'un objet ou d'une capacité, un personnage secondaire important. Réponse courte (un nom ou un terme précis). PAS de question de compréhension (« pourquoi ») : elles sont réservées au niveau difficile. Un fan régulier n'est pas sûr de répondre. Exemple de difficulté (ne le reprends pas) : « Dans Naruto, quel ninja a tué Asuma Sarutobi ? »";
    }
    return "MOYEN : question un peu plus profonde, de fan régulier : le fonctionnement ou l'origine d'un pouvoir, d'une technique ou d'une particularité de personnage (« grâce à quoi », « comment »). Réponse courte (un nom ou un terme précis) que seul un fan régulier connaît, pas une simple question de nom. Exemple de difficulté (ne le reprends pas) : « Grâce à quoi Gojo utilise-t-il l'énergie occulte sans en gaspiller une goutte ? »";
  }

  if (level === 'facile') {
    return "FACILE : culture de base que presque tout le monde connaît (capitales très célèbres, planètes, animaux, couleurs, grands monuments). Exemple de difficulté (ne le reprends pas) : « Quelle planète est la plus proche du Soleil ? »";
  }
  if (level === 'eleve') {
    return "DIFFICILE — QUESTIONS DE COMPRÉHENSION (« Pourquoi ? », « Comment ? », « Quelle est la cause ou la conséquence de... ? ») pour adulte cultivé ou étudiant : histoire précise (traités, batailles, causes), sciences (lois, formules, explications de phénomènes), littérature et arts d'auteurs étrangers, géographie moins connue, mais réponse claire et incontestable. INTERDIT : capitales ou personnages très célèbres, dates scolaires de base, tout ce qu'un collégien sait. Exemples de difficulté (ne les reprends pas) : « Quel traité de 1494 a partagé le Nouveau Monde entre l'Espagne et le Portugal ? », « Pourquoi les saisons existent-elles ? »";
  }
  if (level === 'intermediaire') {
    return "INTERMÉDIAIRE : niveau bac / études supérieures légères : faits précis moins évidents (acteurs et dates de grands événements historiques, scientifiques et leurs découvertes, auteurs et œuvres, géographie moins courante). Réponse courte. Plus dur que le niveau moyen, mais PAS de question de compréhension (« pourquoi »), réservées au niveau difficile. Exemple de difficulté (ne le reprends pas) : « Quel chimiste a établi la classification périodique des éléments en 1869 ? »";
  }
  return "MOYEN : niveau lycée / curieux ; il faut avoir un peu appris ou lu pour répondre (capitales moins évidentes, dates majeures, auteurs, découvertes). Exemple de difficulté (ne le reprends pas) : « Quelle est la capitale de l'Australie ? »";
}

// Groq : uniquement des gros modèles (les petits inventent des questions absurdes)
async function groqStrongJson(prompt, maxTokens = 2500, temperature = 0) {
  const models = [
    ...new Set([cleanEnv(process.env.GROQ_VERIFY_MODEL), 'openai/gpt-oss-120b', 'qwen/qwen3.6-27b', 'llama-3.3-70b-versatile'])
  ].filter(Boolean);
  let lastError = null;

  for (const model of models) {
    try {
      const res = await axios.post(
        'https://api.groq.com/openai/v1/chat/completions',
        {
          model,
          messages: [
            { role: 'system', content: 'Tu es un spécialiste rigoureux de quiz. Tu réponds uniquement par un objet JSON valide.' },
            { role: 'user', content: prompt }
          ],
          temperature,
          ...groqModelTuning(model, maxTokens),
          response_format: { type: 'json_object' }
        },
        { headers: { Authorization: `Bearer ${CONFIG.groqKey}` }, timeout: 45000 }
      );
      return JSON.parse(res.data?.choices?.[0]?.message?.content || '{}');
    } catch (error) {
      lastError = error;
      const status = error?.response?.status;
      if (status === 429 || status === 404 || status === 400 || status >= 500) continue;
      throw error;
    }
  }
  throw lastError || new Error('Groq indisponible.');
}

// Appelle l'IA préférée, puis l'autre en secours
// OpenRouter (modèles GRATUITS, texte) : 3e secours des questions de quiz quand Gemini et Groq échouent.
// Variable optionnelle OPENROUTER_QUIZ_MODEL (un ou plusieurs modèles séparés par des virgules).
let openRouterTextModels = null;
let openRouterTextModelsAt = 0;

async function listOpenRouterTextModels() {
  if (openRouterTextModels && Date.now() - openRouterTextModelsAt < 6 * 3600 * 1000) return openRouterTextModels;

  const res = await axios.get('https://openrouter.ai/api/v1/models', { timeout: 15000 });
  const size = id => Number((String(id).match(/(\d+)b/i) || [])[1]) || 0;

  const models = (res.data?.data || [])
    .filter(
      m =>
        String(m.id).endsWith(':free') &&
        (m.context_length || 0) >= 16000 &&
        (m.architecture?.output_modalities || ['text']).includes('text') &&
        !/embed|moderation|guard|image|vision|-vl|audio|tts/i.test(String(m.id))
    )
    .sort((a, b) => size(b.id) - size(a.id) || (b.context_length || 0) - (a.context_length || 0))
    .map(m => m.id);

  openRouterTextModels = models;
  openRouterTextModelsAt = Date.now();
  return models;
}

async function openRouterQuizJson(prompt, maxTokens = 3500, temperature = 0.7) {
  const forced = cleanEnv(process.env.OPENROUTER_QUIZ_MODEL);
  const models = forced
    ? forced.split(',').map(m => m.trim()).filter(Boolean)
    : (await listOpenRouterTextModels()).slice(0, 4);
  if (!models.length) throw new Error('aucun modèle gratuit disponible sur OpenRouter pour le moment');

  let lastError = null;
  for (const model of models) {
    try {
      const res = await axios.post(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          model,
          messages: [
            { role: 'system', content: 'Tu es un spécialiste rigoureux de quiz. Tu réponds uniquement par un objet JSON valide, sans texte autour.' },
            { role: 'user', content: prompt }
          ],
          temperature,
          max_tokens: maxTokens
        },
        {
          headers: { Authorization: `Bearer ${CONFIG.openrouterKey}`, 'Content-Type': 'application/json', 'X-Title': 'Sitri-Nel' },
          timeout: 90000
        }
      );
      if (res.data?.error) throw new Error(String(res.data.error.message || 'erreur OpenRouter'));
      const text = String(res.data?.choices?.[0]?.message?.content || '').replace(/<think>[\s\S]*?<\/think>/gi, '');
      const parsed = parseJsonLoose(text);
      if (!parsed) throw new Error('réponse illisible');
      return parsed;
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError || new Error('OpenRouter indisponible.');
}

async function quizLlmJson(prompt, { prefer = 'gemini', maxTokens = 3500, temperature = 0.7 } = {}) {
  const order = prefer === 'groq' ? ['groq', 'gemini', 'openrouter'] : ['gemini', 'groq', 'openrouter'];
  let lastError = null;

  for (const provider of order) {
    try {
      if (provider === 'gemini' && CONFIG.geminiKey) {
        const text = await geminiGenerate([{ text: prompt }], { maxTokens, temperature, timeout: 60000 });
        const parsed = parseJsonLoose(text);
        if (parsed) return { data: parsed, provider };
      } else if (provider === 'groq' && CONFIG.groqKey) {
        return { data: await groqStrongJson(prompt, maxTokens, temperature), provider };
      } else if (provider === 'openrouter' && CONFIG.openrouterKey) {
        return { data: await openRouterQuizJson(prompt, maxTokens, temperature), provider };
      }
    } catch (error) {
      lastError = error;
      logger.warn({ provider, status: error?.response?.status, error: error?.message }, 'Quiz : appel IA échoué.');
    }
  }
  throw lastError || new Error('Aucune IA disponible pour les questions.');
}

function quizCandidateLooksValid(question, answer, type = 'court') {
  const long = type === 'explication';
  if (question.length < 15 || question.length > (long ? 260 : 230)) return false;
  if (!/\?\s*$/.test(question)) return false;
  if (!/^[A-ZÀ-ÖØ-Þ«"'(0-9]/.test(question)) return false;
  if (!answer || answer.length > (long ? 220 : 60) || answer.split(/\s+/).length > (long ? 38 : 6)) return false;
  if (/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(question + answer)) return false;
  if (!long && answer.length > 3 && normalizeLoose(question).includes(normalizeLoose(answer))) return false;
  return true;
}

// Relecture : une autre IA répond à l'aveugle, puis un juge valide (exactitude, clarté, univers, niveau)
async function verifyQuizQuestions(list, level = 'moyen', category = 'multivers') {
  if (!list.length) return [];

  const numbered = list.map((q, i) => `${i + 1}. ${q.univers ? `[${q.univers}] ` : ''}${q.question}`).join('\n');

  let blind;
  try {
    const out = await quizLlmJson(
      `Réponds de façon exacte à chaque question de quiz : en quelques mots pour une question de nom ou de fait, en UNE phrase courte pour une question « pourquoi / comment / dans quel but ». Si tu n'es pas certain, mets "?".\n\n${numbered}\n\nRéponds en JSON : {"items":[{"n":1,"answer":"..."}]}`,
      { prefer: 'groq', maxTokens: 2500, temperature: 0 }
    );
    blind = out.data;
  } catch (error) {
    logger.warn({ error: error?.message }, 'Quiz : relecture (réponses à l’aveugle) impossible.');
    return [];
  }

  const given = new Map();
  for (const item of blind?.items || []) given.set(Number(item?.n), String(item?.answer || '').trim());

  const multivers = category === 'multivers';
  const rows = list
    .map((q, i) => {
      const head = `${i + 1}. ${q.univers ? `[${q.univers}] ` : ''}${q.question} | Réponse proposée : ${q.answer}`;
      const keys = q.answerType === 'explication' ? ` | Idées essentielles attendues : ${(q.keypoints || []).join(' ; ')}` : '';
      return `${head}${keys} | Réponse indépendante : ${given.get(i + 1) || '?'}`;
    })
    .join('\n');

  let verdict;
  try {
    const out = await quizLlmJson(
      `Tu es relecteur EXIGEANT d'un quiz francophone ${multivers ? 'sur les animés, mangas et manhwas' : 'de culture générale'}. Pour chaque ligne, réponds :
- "same" : true si la réponse proposée et la réponse indépendante désignent la même chose (écritures, VO/VF, forme courte acceptées). Pour une question « pourquoi / comment » : true si les deux réponses expriment la même idée essentielle, même avec des mots différents ;
- "ok" : true SEULEMENT si la réponse proposée est exacte, si tout ce que la question affirme est vrai, si la question est claire, sensée, bien écrite en français, compréhensible seule, et n'admet qu'UNE seule bonne réponse (pas de double volet, pas de record contestable, pas de donnée qui change avec le temps). Pour une question « pourquoi / comment » : ok seulement si la réponse correspond à ce que l'œuvre ou les faits établissent CLAIREMENT (jamais une interprétation de fan, une théorie ou un point débattu) et si les idées essentielles attendues sont exactes et suffisantes ;
${multivers ? '- "univers_ok" : true si la question ET la réponse appartiennent bien à l\'univers indiqué entre crochets, sinon false ;\n' : ''}- "difficulte" : entier de 1 à 5, noté SÉVÈREMENT (en cas de doute, mets la note la plus BASSE) : 1 = connu de tout le monde, même sans connaître l'œuvre ou le sujet ; 2 = connu de quelqu'un qui a vu quelques épisodes ou fait des études de base ; 3 = connu d'un fan régulier ou d'un lycéen sérieux ; 4 = connu seulement d'un fan assidu (qui a revu l'œuvre) ou d'un adulte très cultivé ; 5 = détail que très peu de gens connaissent.
Au moindre doute, mets "ok" à false. Une question absurde, incohérente ou mal formulée est toujours rejetée.
Niveau visé : ${quizLevelInstruction(category, level)}

${rows}

Réponds en JSON : {"items":[{"n":1,"same":true,"ok":true,${multivers ? '"univers_ok":true,' : ''}"difficulte":2}]}`,
      { prefer: 'gemini', maxTokens: 3000, temperature: 0 }
    );
    verdict = out.data;
  } catch (error) {
    logger.warn({ error: error?.message }, 'Quiz : relecture (juge) impossible.');
    return [];
  }

  const byN = new Map();
  for (const item of verdict?.items || []) byN.set(Number(item?.n), item);

  const band = { facile: [1, 2], moyen: [3, 3], intermediaire: [3, 4], eleve: [4, 5] }[level] || [1, 5];

  return list.filter((q, i) => {
    const v = byN.get(i + 1);
    if (!v) return false;
    const blindAnswer = given.get(i + 1);
    const agrees =
      v.same === true ||
      (q.answerType !== 'explication' && Boolean(blindAnswer && blindAnswer !== '?' && isQuizAnswerCorrect(blindAnswer, q)));
    const ok = v.ok === true;
    const universeOk = !multivers || v.univers_ok === true;
    const d = Number(v.difficulte);
    const levelOk = Number.isFinite(d) ? d >= band[0] && d <= band[1] : level !== 'eleve';
    return agrees && ok && universeOk && levelOk;
  });
}

async function generateTextQuizQuestions(category, total, level = 'moyen', onProgress = null, opts = {}) {
  const questions = [];
  const usedAnswers = new Set();
  const usedUnivers = [];
  const history = await loadQuizHistory(category);
  const excludeKeys = new Set((opts.exclude || []).map(q => normalizeLoose(q)));
  const excludeTokenSets =
    category === 'cg'
      ? (opts.exclude || []).map(q => quizTokenSet(q)).filter(set => set.size >= 3)
      : [];

  const startedAt = Date.now();
  const budgetMs = opts.budgetMs || 90000;
  const maxAttempts = Math.max(6, Math.ceil(total / 2) + 4);
  let attempts = 0;
  let failures = 0;

  while (questions.length < total && attempts < maxAttempts && Date.now() - startedAt < budgetMs) {
    attempts++;
    const need = Math.min(10, total - questions.length + 4);
    const recent =
      [...questions.map(q => q.question), ...(opts.exclude || []).slice(-12), ...history.recent].slice(0, 30).join(' | ') ||
      'aucune';

    // Niveau difficile : surtout des questions de compréhension (« pourquoi ? »), jugées sur le sens
    const explicationShare = level === 'eleve' ? (category === 'multivers' ? 0.9 : 0.7) : 0;
    const nExplication = Math.round(need * explicationShare);
    const typeSpec = nExplication
      ? `
TYPES : exactement ${nExplication} question(s) de type "explication" (« Pourquoi... ? », « Dans quel but... ? », « Comment... ? », « Quelle est la conséquence de... ? »), les autres de type "court".
- "explication" : "answer" = la réponse complète en 1 ou 2 phrases (30 mots maximum) ; "keypoints" = 2 à 3 idées essentielles que la réponse d'un joueur doit contenir. La réponse doit être CLAIREMENT établie par l'œuvre ou les faits (jamais une interprétation, une théorie ou un point débattu) ;
- "court" : réponse de 1 à 5 mots, "keypoints" = [].
`
      : '';
    const schema = nExplication
      ? '"type":"court|explication","question":"...","answer":"...","keypoints":["..."],"alts":["variante acceptable"]'
      : '"question":"...","answer":"...","alts":["variante acceptable"]';

    const prompt =
      category === 'multivers'
        ? `Tu es créateur de quiz, expert en animés, mangas et manhwas, et tu écris en français naturel.
Génère exactement ${need} questions de quiz de niveau ${quizLevelInstruction('multivers', level)}

UNIVERS : choisis ${need} univers DIFFÉRENTS (une seule question par univers) parmi : ${shuffleInPlace([...QUIZ_MULTIVERS_UNIVERSES]).slice(0, Math.max(need * 3, 24)).join(', ')}.
Évite ces univers déjà utilisés ici : ${usedUnivers.slice(-20).join(', ') || 'aucun'}.
${typeSpec}
QUALITÉ — chaque question doit :
- être claire, complète, grammaticalement correcte et naturelle, comme un fan qui lance un quiz à ses amis ;
- ${quizMultiversFocus(level)}
- porter sur un fait précis, CERTAIN et vérifiable de l'œuvre originale (canon) : jamais de théorie de fans, de classement de puissance, d'opinion, de numéro d'épisode ou de chapitre ;
- avoir UNE seule bonne réponse, qui ne figure pas dans la question ;
- utiliser les noms de la VF/VOSTFR connus des fans francophones ;
- respecter exactement le niveau demandé ;
- si tu as le moindre doute sur la réponse, change de question.
Questions déjà posées (interdites) : ${recent}.
Réponds en JSON : {"questions":[{"univers":"nom de l'œuvre",${schema}}]}`
        : `Tu es créateur de quiz de culture générale, et tu écris en français naturel.
Génère exactement ${need} questions de quiz de niveau ${quizLevelInstruction('cg', level)}

THÈMES : varie les sujets (une seule question par thème dans ce lot) parmi : ${shuffleInPlace([...QUIZ_CG_TOPICS]).slice(0, Math.max(6, Math.min(need, QUIZ_CG_TOPICS.length))).join(' ; ')}.
${typeSpec}
QUALITÉ — chaque question doit :
- être claire, complète, grammaticalement correcte et naturelle, comme à l'oral ;
- avoir UNE seule bonne réponse précise et incontestable, qui ne figure pas dans la question ;
- JAMAIS de record contestable, de chiffre qui change avec le temps (population, classement), de sujet d'actualité ou de question piège ;
- ne JAMAIS reprendre un fait déjà couvert par les questions déjà posées, même reformulé : chaque question porte sur un fait différent ;
- respecter exactement le niveau demandé ;
- si tu as le moindre doute sur la réponse, change de question.
Questions déjà posées (interdites) : ${recent}.
Réponds en JSON : {"questions":[{${schema},"person":false}]}`;

    try {
      const { data } = await quizLlmJson(prompt, { prefer: 'gemini', maxTokens: 5000, temperature: 0.8 });
      const list = Array.isArray(data?.questions) ? data.questions : [];
      const batch = [];

      for (const item of list) {
        const question = String(item?.question || '').trim();
        const answer = String(item?.answer || '').trim();
        const type = nExplication && item?.type === 'explication' ? 'explication' : 'court';
        if (!quizCandidateLooksValid(question, answer, type)) continue;

        const keypoints =
          type === 'explication'
            ? (Array.isArray(item?.keypoints) ? item.keypoints : [])
                .map(k => String(k || '').trim())
                .filter(k => k && k.length <= 140)
                .slice(0, 4)
            : [];
        if (type === 'explication' && !keypoints.length) continue;

        const key = normalizeLoose(question);
        const answerKey = normalizeLoose(answer);
        if (excludeKeys.has(key) || history.keys.has(`q:${key}`)) continue;
        if (questions.some(q => normalizeLoose(q.question) === key) || batch.some(q => normalizeLoose(q.question) === key)) continue;
        if (type === 'court') {
          if (usedAnswers.has(answerKey) || batch.some(q => q.answerType === 'court' && normalizeLoose(q.answer) === answerKey)) continue;
        }

        if (category === 'cg') {
          const lotTokens = [...questions, ...batch].map(q => quizTokenSet(q.question));
          if (isRepeatedCgQuestion(history, { question, answer, answerType: type }, [...excludeTokenSets, ...lotTokens])) continue;
        }

        let univers = '';
        if (category === 'multivers') {
          univers = String(item?.univers || '').trim();
          if (!univers) continue;
          const topic = normalizeLoose(univers);
          if (batch.some(q => normalizeLoose(q.univers) === topic)) continue;
        }

        let alts = type === 'explication' ? [] : cleanQuizAlts(item?.alts, question);
        const person = category === 'cg' && type === 'court' && item?.person === true;
        if (person) {
          const tokens = significantTokens(answer);
          if (tokens.length >= 2) {
            const last = tokens[tokens.length - 1];
            if (!alts.some(a => significantTokens(a).includes(last))) alts.push(last);
          }
        }

        batch.push({
          type: 'text',
          answerType: type,
          person,
          univers,
          question,
          answer,
          alts,
          keypoints,
          histKeys: [{ key: `q:${key}`, label: question }]
        });
      }

      const verified = await verifyQuizQuestions(batch, level, category);
      for (const q of verified) {
        if (questions.length >= total) break;
        questions.push(q);
        if (q.answerType === 'court') usedAnswers.add(normalizeLoose(q.answer));
        if (q.univers) usedUnivers.push(q.univers);
      }

      failures = 0;
      if (onProgress && questions.length) {
        try {
          onProgress(questions.length, total);
        } catch {}
      }
    } catch (error) {
      failures++;
      const status = error?.response?.status;
      lastQuizGenerationError = `IA ${status || ''} : ${String(error?.message || error).slice(0, 150)}`;
      logger.warn({ status, error: error?.message }, 'Sitri~Quiz : génération de questions échouée.');
      if (failures >= 2) break;
      await sleep(2500 * failures);
    }
  }

  return questions;
}

// ─── RÉSERVE DE QUESTIONS IA DÉJÀ RELUES ───
// Le bot prépare en arrière-plan, pour chaque catégorie et chaque niveau, des questions vérifiées :
// au lancement d'un quiz elles sont prêtes tout de suite et les questions ne se répètent plus.

const QUIZ_RESERVE_TARGET = 200;
const QUIZ_RESERVE_BATCH = 10;
const QUIZ_FRESH_TARGET = 200; // questions neuves visées par catégorie et niveau
const QUIZ_RESERVE_MAX_ROWS = 600;
const QUIZ_RESERVE_DAILY_BATCHES = 50; // plafond par jour pour ménager les quotas des IA
const QUIZ_RESERVE_VERSION = 'v6';
let quizReserveDay = '';
let quizReserveDayCount = 0;
const quizReserveDemand = new Set();
let quizLiveGenerations = 0;
let quizReserveBusy = false;
let quizReserveWorkerStarted = false;
let quizReserveFailStreak = 0;

// QUIZ_AI=0 désactive les questions IA (seule la banque est utilisée). Il faut GEMINI_API_KEY ou GROQ_API_KEY.
function quizAiDisabled() {
  return cleanEnv(process.env.QUIZ_AI) === '0' || !(CONFIG.geminiKey || CONFIG.groqKey || CONFIG.openrouterKey);
}

function quizReserveDailyBatches() {
  const day = new Date().toISOString().slice(0, 10);
  if (day !== quizReserveDay) {
    quizReserveDay = day;
    quizReserveDayCount = 0;
  }
  return quizReserveDayCount;
}

async function markQuizReserveDemand(category, level) {
  quizReserveDemand.add(`${category}:${level}`);
}

async function quizReserveRows(category, level) {
  try {
    const res = await executeDbWithRetry({
      sql: 'SELECT id, payload FROM quiz_reserve WHERE category = ? AND level = ? ORDER BY id ASC',
      args: [category, level]
    });
    return res.rows || [];
  } catch (error) {
    logger.warn({ error: error?.message }, 'Réserve quiz : lecture impossible.');
    return [];
  }
}

async function quizReserveAdd(category, level, questions) {
  for (const q of questions) {
    try {
      await executeDbWithRetry({
        sql: 'INSERT INTO quiz_reserve (category, level, payload, created_at) VALUES (?, ?, ?, ?)',
        args: [category, level, JSON.stringify(q), Date.now()]
      });
    } catch (error) {
      logger.warn({ error: error?.message }, 'Réserve quiz : question non enregistrée.');
    }
  }
}

// Retourne 'ok' (des questions ajoutées), 'full' (rien à faire) ou 'fail'
async function refillQuizReserveOnce() {
  if (
    quizReserveBusy ||
    quizLiveGenerations > 0 ||
    quizAiDisabled() ||
    quizReserveDailyBatches() >= QUIZ_RESERVE_DAILY_BATCHES
  ) {
    return 'full';
  }
  quizReserveBusy = true;

  try {
    // On complète là où il reste le moins de questions NEUVES (jamais posées)
    let best = null;
    for (const category of ['multivers', 'cg']) {
      const history = await loadQuizHistory(category);
      for (const level of quizLevelsFor(category)) {
        const parsed = [];
        for (const row of await quizReserveRows(category, level)) {
          try {
            parsed.push({ id: row.id, question: String(JSON.parse(String(row.payload)).question || '') });
          } catch {}
        }
        const bankTexts = bankQuestionTexts(category, level);
        const isNew = text => !history.keys.has(`q:${normalizeLoose(text)}`);
        const fresh = parsed.filter(p => isNew(p.question)).length + bankTexts.filter(isNew).length;
        if (fresh < QUIZ_FRESH_TARGET && (!best || fresh < best.fresh)) best = { category, level, fresh, parsed, bankTexts };
      }
    }
    if (!best) return 'full';

    // Réserve trop pleine : on retire les plus anciennes questions déjà posées pour faire de la place
    if (best.parsed.length >= QUIZ_RESERVE_MAX_ROWS) {
      const history = await loadQuizHistory(best.category);
      const key = p => `q:${normalizeLoose(p.question)}`;
      const oldest = best.parsed
        .filter(p => history.keys.has(key(p)))
        .sort((a, b) => (history.times.get(key(a)) || 0) - (history.times.get(key(b)) || 0))
        .slice(0, 80);
      for (const p of oldest) {
        await executeDbWithRetry({ sql: 'DELETE FROM quiz_reserve WHERE id = ?', args: [p.id] }).catch(() => {});
      }
    }

    const questions = await generateTextQuizQuestions(best.category, QUIZ_RESERVE_BATCH, best.level, null, {
      budgetMs: 90000,
      exclude: [...best.parsed.map(p => p.question), ...best.bankTexts]
    });
    quizReserveDayCount++;

    if (!questions.length) return 'fail';
    await quizReserveAdd(best.category, best.level, questions);
    logger.info(
      { category: best.category, level: best.level, ajoutees: questions.length, neuves_avant: best.fresh },
      'Réserve quiz : questions ajoutées.'
    );
    return 'ok';
  } catch (error) {
    logger.warn({ error: error?.message }, 'Réserve quiz : réapprovisionnement échoué.');
    return 'fail';
  } finally {
    quizReserveBusy = false;
  }
}

function startQuizReserveWorker() {
  if (quizReserveWorkerStarted) return;
  quizReserveWorkerStarted = true;

  // Les anciennes questions (versions précédentes, qualité insuffisante) sont supprimées une seule fois
  (async () => {
    try {
      const res = await executeDbWithRetry({
        sql: "SELECT value FROM bot_flags WHERE key = 'quiz_reserve_version'",
        args: []
      });
      if (quizAiDisabled() || String(res.rows?.[0]?.value || '') !== QUIZ_RESERVE_VERSION) {
        await executeDbWithRetry({ sql: 'DELETE FROM quiz_reserve', args: [] });
        await executeDbWithRetry({
          sql: `INSERT INTO bot_flags (key, value) VALUES ('quiz_reserve_version', ?)
                ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
          args: [QUIZ_RESERVE_VERSION]
        });
      }
    } catch (error) {
      logger.warn({ error: error?.message }, 'Réserve quiz : nettoyage impossible.');
    }
  })();

  if (quizAiDisabled()) return;

  const loop = async () => {
    let delay = 10 * 60 * 1000;
    try {
      const status = await refillQuizReserveOnce();
      if (status === 'ok') {
        quizReserveFailStreak = 0;
        delay = 40 * 1000;
      } else if (status === 'fail') {
        quizReserveFailStreak++;
        delay = Math.min(15 * 60 * 1000, 2 * 60 * 1000 * quizReserveFailStreak); // on ménage les IA si elles sont saturées
      }
    } catch {}
    setTimeout(loop, delay);
  };

  setTimeout(loop, 45 * 1000);
}

let lastQuizGenerationError = '';

async function fetchAniListCharacters(page) {
  const res = await axios.post(
    'https://graphql.anilist.co',
    {
      query: `query ($page: Int) {
        Page(page: $page, perPage: 50) {
          characters(sort: FAVOURITES_DESC) {
            id
            name { full alternative }
            image { large }
            media(perPage: 1, sort: POPULARITY_DESC) { nodes { title { romaji english } } }
          }
        }
      }`,
      variables: { page }
    },
    { headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, timeout: 15000 }
  );

  const out = [];
  for (const c of res.data?.data?.Page?.characters || []) {
    const imageUrl = c?.image?.large || '';
    const name = String(c?.name?.full || '').trim();
    if (!c?.id || !name || !imageUrl || imageUrl.includes('default')) continue;

    const title = c?.media?.nodes?.[0]?.title;
    out.push({
      id: `al${c.id}`,
      type: 'image',
      imageUrl,
      answer: name,
      alts: (c?.name?.alternative || []).map(String).filter(a => a.length <= 30).slice(0, 4),
      hintText: String(title?.english || title?.romaji || '')
    });
  }
  return out;
}

async function fetchJikanCharacters(page) {
  const res = await axios.get('https://api.jikan.moe/v4/top/characters', {
    params: { page, limit: 25 },
    timeout: 15000
  });

  const out = [];
  for (const c of res.data?.data || []) {
    const imageUrl = c?.images?.jpg?.image_url || c?.images?.webp?.image_url || '';
    if (!c?.mal_id || !imageUrl || imageUrl.includes('questionmark')) continue;

    let name = String(c.name || '').trim();
    if (name.includes(',')) {
      const [last, first] = name.split(',').map(part => part.trim());
      name = `${first} ${last}`.trim();
    }
    if (!name) continue;

    out.push({
      id: `jk${c.mal_id}`,
      type: 'image',
      imageUrl,
      answer: name,
      alts: Array.isArray(c.nicknames) ? c.nicknames.map(String).slice(0, 4) : [],
      hintText: ''
    });
  }
  return out;
}

const ANILIST_MEDIA_QUERY = `query ($page: Int, $perPage: Int) {
  Page(page: $page, perPage: $perPage) {
    media(type: ANIME, sort: POPULARITY_DESC, isAdult: false, format_in: [TV, MOVIE, ONA]) {
      id
      title { romaji english }
      synonyms
      coverImage { extraLarge large }
    }
  }
}`;

// On écarte les suites et saisons : l'univers doit être identifiable par son titre principal
const POSTER_SEQUEL_RE = /(season|saison|2nd|3rd|\dth|part\s*\d|cour|final|shippuden|\bii\b|\biii\b|\b[2-9]\b\s*$)/i;

async function fetchAniListPosters(page) {
  const res = await axios.post(
    'https://graphql.anilist.co',
    { query: ANILIST_MEDIA_QUERY, variables: { page, perPage: 50 } },
    { timeout: 15000, headers: { 'Content-Type': 'application/json', Accept: 'application/json' } }
  );

  const out = [];
  for (const m of res.data?.data?.Page?.media || []) {
    const imageUrl = m?.coverImage?.extraLarge || m?.coverImage?.large || '';
    const title = String(m?.title?.english || m?.title?.romaji || '').trim();
    if (!m?.id || !imageUrl || !title) continue;
    if (POSTER_SEQUEL_RE.test(title) || POSTER_SEQUEL_RE.test(String(m?.title?.romaji || ''))) continue;

    const alts = [m.title?.romaji, m.title?.english, ...(Array.isArray(m.synonyms) ? m.synonyms : [])]
      .filter(Boolean)
      .map(String)
      .filter(name => name !== title)
      .slice(0, 8);

    out.push({ type: 'image', kind: 'poster', id: `m${m.id}`, imageUrl, answer: title, alts, hintText: '' });
  }
  return out;
}

// Titres acceptés pour chaque affiche : VF / VOSTFR / anglais / romaji / abréviations qui existent vraiment
async function enrichPosterQuestions(list) {
  if (!CONFIG.groqKey || !list.length) return list;

  try {
    const items = list
      .map((q, i) => `${i + 1}. ${q.answer}${q.alts?.length ? ` — autres titres : ${q.alts.join(' / ')}` : ''}`)
      .join('\n');

    const data = await groqJson(
      `Voici des animés :
${items}

Pour chacun, donne dans "accept" tous les titres sous lesquels on le connaît réellement : titre français (VF ou VOSTFR), titre anglais, titre japonais romanisé, abréviations courantes (ex. SNK, JJK, HxH), transcriptions existantes.
N'invente rien : uniquement des titres qui existent vraiment pour CET animé.
Réponds en JSON : {"items":[{"n":1,"accept":["..."]}]}`,
      3500,
      0
    );

    for (const item of data?.items || []) {
      const q = list[Number(item?.n) - 1];
      if (q && Array.isArray(item.accept)) {
        q.alts = [...new Set([...(q.alts || []), ...item.accept.map(String)])].slice(0, 16);
      }
    }
  } catch (error) {
    logger.warn({ error: error?.message }, 'Sitri~Quiz : titres des affiches non enrichis.');
  }

  return list;
}

async function generateIdvQuizQuestions(total, level = 'moyen') {
  const history = await loadQuizHistory('idv');
  pruneQuizHistory('idv').catch(() => {});

  const pool = [];
  const seen = new Set();
  const fresh = () => pool.filter(item => !history.keys.has(`m:${item.id}`));

  const { from, to } = idLevelPages(level);
  const pages = [];
  for (let page = from; page <= to; page++) pages.push(page);
  shuffleInPlace(pages);

  let fetched = 0;
  for (const page of pages) {
    if (fresh().length >= total + 4 || fetched >= 6) break;
    fetched++;
    try {
      for (const item of await fetchAniListPosters(page)) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        pool.push(item);
      }
    } catch (error) {
      lastQuizGenerationError = `AniList : ${String(error?.response?.status || error?.message || error).slice(0, 120)}`;
      logger.warn({ error: error?.message, page }, 'Sitri~Quiz : AniList indisponible (affiches).');
    }
    await sleep(700);
  }

  let chosen = shuffleInPlace(fresh());
  if (chosen.length < total) {
    const rest = shuffleInPlace(pool.filter(item => !chosen.includes(item)));
    chosen = chosen.concat(rest);
  }
  chosen = chosen.slice(0, total);

  for (const item of chosen) item.histKeys = [{ key: `m:${item.id}`, label: item.answer }];

  return enrichPosterQuestions(chosen);
}

function idLevelPages(level) {
  // Pages de 50 personnages classés par popularité (AniList)
  if (level === 'facile') return { from: 1, to: 2 };
  if (level === 'eleve') return { from: 11, to: 30 };
  return { from: 3, to: 10 };
}

// Toutes les écritures acceptables (variantes de transcription, prénom, surnoms, nom de famille unique)
async function enrichIdQuestions(list) {
  if (!CONFIG.groqKey || !list.length) return list;

  try {
    const items = list
      .map(
        (q, i) =>
          `${i + 1}. ${q.answer}${q.hintText ? ` (${q.hintText})` : ''}${q.alts?.length ? ` — alias : ${q.alts.join(', ')}` : ''}`
      )
      .join('\n');

    const data = await groqJson(
      `Voici des personnages d'anime/manga :
${items}

Pour chacun, donne dans "accept" toutes les réponses acceptables dans un quiz d'identification :
- toutes les orthographes, transcriptions et traductions de son nom qui EXISTENT réellement (ex. « Tohru » et « Tooru », « Dokja » et « Dok-ja ») ;
- le prénom seul, le nom d'usage, les surnoms connus ;
- le nom de famille seul UNIQUEMENT s'il identifie ce personnage de façon unique dans son œuvre (« Isagi », « Gojo », « Uzui », « Urahara » : oui, ces personnages sont surtout connus par leur nom de famille et leur prénom passe aussi ; « Uchiha », « Elric », « Zoldyck » : non, d'autres membres sont connus).
N'invente rien : uniquement des écritures du MÊME personnage.
Réponds en JSON : {"items":[{"n":1,"accept":["..."]}]}`,
      3500,
      0
    );

    for (const item of data?.items || []) {
      const q = list[Number(item?.n) - 1];
      if (q && Array.isArray(item.accept)) {
        q.alts = [...new Set([...(q.alts || []), ...item.accept.map(String)])].slice(0, 14);
      }
    }
  } catch (error) {
    logger.warn({ error: error?.message }, 'Sitri~Quiz : écritures des noms non enrichies.');
  }

  return list;
}

async function generateIdQuizQuestions(total, level = 'moyen') {
  const history = await loadQuizHistory('id');
  pruneQuizHistory('id').catch(() => {});

  const pool = [];
  const seen = new Set();
  const addAll = list => {
    for (const item of list) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      pool.push(item);
    }
  };
  const fresh = () => pool.filter(item => !history.keys.has(`c:${item.id}`));

  const { from, to } = idLevelPages(level);
  const pages = [];
  for (let page = from; page <= to; page++) pages.push(page);
  shuffleInPlace(pages);

  let fetched = 0;
  for (const page of pages) {
    if (fresh().length >= total + 4 || fetched >= 6) break;
    fetched++;
    try {
      addAll(await fetchAniListCharacters(page));
    } catch (error) {
      lastQuizGenerationError = `AniList : ${String(error?.response?.status || error?.message || error).slice(0, 120)}`;
      logger.warn({ error: error?.message, page }, 'Sitri~Quiz : AniList indisponible.');
    }
    await sleep(700);
  }

  // Secours : Jikan (MyAnimeList)
  if (pool.length < total) {
    const jikanPages = new Set();
    const wanted = Math.ceil(total / 8) + 1;
    while (jikanPages.size < wanted) jikanPages.add(3 + Math.floor(Math.random() * 28));

    for (const page of jikanPages) {
      try {
        addAll(await fetchJikanCharacters(page));
      } catch (error) {
        lastQuizGenerationError = `Jikan : ${String(error?.response?.status || error?.message || error).slice(0, 120)}`;
        logger.warn({ error: error?.message, page }, 'Sitri~Quiz : Jikan indisponible.');
      }
      await sleep(600);
    }
  }

  // Personnages jamais posés d'abord ; si on en manque, on complète avec les plus anciens
  let chosen = shuffleInPlace(fresh());
  if (chosen.length < total) {
    const rest = shuffleInPlace(pool.filter(item => !chosen.includes(item)));
    chosen = chosen.concat(rest);
  }
  chosen = chosen.slice(0, total);

  for (const item of chosen) item.histKeys = [{ key: `c:${item.id}`, label: item.answer }];

  return enrichIdQuestions(chosen);
}

async function downloadQuizImage(url) {
  const res = await axios.get(url, {
    responseType: 'arraybuffer',
    timeout: 15000,
    maxContentLength: 8 * 1024 * 1024,
    headers: { 'User-Agent': 'Mozilla/5.0 (compatible; Sitri-Nel)' }
  });
  const buffer = Buffer.from(res.data);
  if (!buffer.length) throw new Error('image vide');
  return buffer;
}

// --- Déroulement du quiz

function clearAutoQuizTimers(session) {
  for (const key of ['timer', 'hintTimer', 'nextTimer', 'setupTimer']) {
    if (session[key]) {
      clearTimeout(session[key]);
      session[key] = null;
    }
  }
}

const QUIZ_PODIUM_REWARDS = [
  { rank: '🥇 1er', coins: 200, xp: 20 },
  { rank: '🥈 2e', coins: 100, xp: 10 },
  { rank: '🥉 3e', coins: 50, xp: 5 }
];

async function distributeQuizRewards(ranking) {
  const linesOut = [];
  for (let i = 0; i < ranking.length; i++) {
    const player = ranking[i];
    const tag = `@${getNumber(player.jid)}`;
    if (i < 3) {
      const reward = QUIZ_PODIUM_REWARDS[i];
      await addRewards(player.jid, reward.coins, reward.xp).catch(() => {});
      linesOut.push(
        `*├ ◈ ${reward.rank} : ${tag} (${player.points}p)*\n*│   ↳ +${reward.coins} XCoins 💰 | +${reward.xp} XP ⭐*`
      );
    } else {
      linesOut.push(`*├ ◈ ▫️ ${i + 1}e : ${tag} (${player.points}p)*`);
    }
  }
  return linesOut;
}

async function finishAutoQuiz(session, { stopped = false } = {}) {
  if (autoQuizzes.get(session.chatJid) !== session) return;

  autoQuizzes.delete(session.chatJid);
  clearAutoQuizTimers(session);
  session.stage = 'ended';

  const jid = session.chatJid;
  const ranking = rankQuizPlayers(session);

  try {
    if (stopped) await quizSend(jid, { text: '🛑 Quiz arrêté.' });

    if (!ranking.length) {
      await quizSend(jid, { text: '🏁 Quiz terminé : aucun point marqué.' });
      return;
    }

    const rows = ranking.map(player => ({
      label: `@${getNumber(player.jid)}`,
      points: player.points
    }));

    const category = AUTO_QUIZ_CATEGORIES[session.category];
    const levelInfo = AUTO_QUIZ_LEVELS[session.level];
    const info = category
      ? `${category.icon} ${category.label}${levelInfo ? ` • ${levelInfo.icon} ${levelInfo.label}` : ''} • ${session.asked || 0} question${(session.asked || 0) > 1 ? 's' : ''}`
      : '';

    await quizSend(jid, {
      text: buildQuizBoard({ title: 'RÉCAPITULATIF', rows, info }),
      mentions: ranking.map(player => player.jid)
    });

    await sleep(800);
    await quizSend(jid, { text: QUIZ_THANKS_TEXT });
  } catch (error) {
    logger.warn({ error: error?.message }, 'Sitri~Quiz : envoi du récapitulatif impossible.');
  }
}

async function askNextAutoQuestion(session) {
  if (autoQuizzes.get(session.chatJid) !== session || session.stage !== 'running') return;

  const jid = session.chatJid;
  const category = AUTO_QUIZ_CATEGORIES[session.category];

  while (true) {
    session.index += 1;
    if (session.index >= session.questions.length) {
      await finishAutoQuiz(session);
      return;
    }

    const q = session.questions[session.index];
    const number = session.index + 1;
    // Les questions d'explication (« pourquoi ? ») demandent une phrase : 35 secondes au lieu de 20
  const timeMs = q.answerType === 'explication' ? 35000 : AUTO_QUIZ_TIME_MS;
  const seconds = Math.round(timeMs / 1000);

    try {
      if (q.type === 'image') {
        const image = await downloadQuizImage(q.imageUrl);
        await quizSend(jid, {
          image,
          caption: `${q.kind === 'poster' ? '🎴' : '🖼️'} *Question ${number}/${session.questions.length}* — ${q.kind === 'poster' ? 'Quel est cet univers (anime) ?' : 'Qui est ce personnage ?'}\n\n⏱️ ${seconds} secondes`
        });
      } else {
        const lines = [`❓ *Question ${number}/${session.questions.length}* — ${category.icon} ${category.label}`, '', q.question];
        if (q.univers) lines.push('', `📺 *${q.univers}*`);
        lines.push('', `⏱️ ${seconds} secondes`);
        await quizSend(jid, { text: lines.join('\n') });
      }
    } catch (error) {
      logger.warn({ error: error?.message }, 'Sitri~Quiz : question non envoyée, passage à la suivante.');
      continue;
    }

    session.asked = (session.asked || 0) + 1;
    markQuizQuestionAsked(session.category, q).catch(() => {});
    session.current = q;
    session.answered = false;

    if (q.type === 'image') {
      session.hintTimer = setTimeout(async () => {
        if (autoQuizzes.get(jid) !== session || session.answered || session.current !== q) return;
        const first = significantTokens(q.answer)[0] || '';
        const hint = q.hintText
          ? `💡 Indice : ça vient de *${q.hintText}*`
          : first
            ? `💡 Indice : ${q.kind === 'poster' ? 'le titre' : 'le nom'} commence par *${first[0].toUpperCase()}*`
            : '';
        if (hint) await quizSend(jid, { text: hint }).catch(() => {});
      }, Math.round(AUTO_QUIZ_TIME_MS / 2));
    }

    session.timer = setTimeout(async () => {
      if (autoQuizzes.get(jid) !== session || session.answered || session.current !== q) return;
      session.answered = true;
      if (session.hintTimer) clearTimeout(session.hintTimer);
      await quizSend(jid, { text: `⏱️ Temps écoulé ! La réponse était : *${q.answer}*` }).catch(() => {});
      session.nextTimer = setTimeout(() => askNextAutoQuestion(session), 2500);
    }, timeMs);

    return;
  }
}

// Donne le point au premier qui trouve et répond simplement ☑️
async function awardAutoQuizPoint(session, q, sender, message) {
  if (autoQuizzes.get(session.chatJid) !== session || session.answered || session.current !== q) return false;

  session.answered = true;
  clearTimeout(session.timer);
  if (session.hintTimer) clearTimeout(session.hintTimer);
  session.timer = null;
  session.hintTimer = null;

  session.scores[sender] = Number(session.scores[sender] || 0) + 1;
  session.lastAt[sender] = Date.now();

  await quizSend(session.chatJid, { text: '☑️' }, { quoted: message }).catch(() => {});

  session.nextTimer = setTimeout(() => askNextAutoQuestion(session), 2000);
  return true;
}

async function startAutoQuiz(session) {
  const jid = session.chatJid;
  const category = AUTO_QUIZ_CATEGORIES[session.category];

  try {
    await quizSend(jid, {
      text: `🚀 *QUIZ LANCÉ !*\n\n${category.icon} Catégorie : *${category.label}*\n${(AUTO_QUIZ_LEVELS[session.level] || AUTO_QUIZ_LEVELS.moyen).icon} Niveau : *${(AUTO_QUIZ_LEVELS[session.level] || AUTO_QUIZ_LEVELS.moyen).label}*\n📋 ${session.total} questions\n\nPréparation des questions...`
    });

    const questions =
      session.category === 'id'
        ? await generateIdQuizQuestions(session.total, session.level || 'moyen')
        : session.category === 'idv'
          ? await generateIdvQuizQuestions(session.total, session.level || 'moyen')
          : await prepareBankQuizQuestions(session, text => quizSend(jid, { text }).catch(() => {}));

    if (autoQuizzes.get(jid) !== session) return;

    if (questions.length < 3) {
      autoQuizzes.delete(jid);
      clearAutoQuizTimers(session);
      await quizSend(jid, {
        text:
          '⚠️ Impossible de préparer les questions pour le moment. Réessaie avec Xquiz dans un instant.' +
          (cleanEnv(process.env.XPLAY_DEBUG) === '1' && lastQuizGenerationError
            ? `\n\n🛠️ Diagnostic : ${lastQuizGenerationError}`
            : '')
      });
      return;
    }

    if (questions.length < session.total) {
      await quizSend(jid, {
        text: `⚠️ Seulement ${questions.length} question${questions.length > 1 ? 's' : ''} disponible${questions.length > 1 ? 's' : ''} sur ${session.total} demandées : on joue avec celles-là.`
      }).catch(() => {});
    }

    session.questions = questions;
    session.total = questions.length;
    session.stage = 'running';
    session.index = -1;

    await askNextAutoQuestion(session);
  } catch (error) {
    logger.warn({ error: error?.message }, 'Sitri~Quiz : démarrage impossible.');
    autoQuizzes.delete(jid);
    clearAutoQuizTimers(session);
    await quizSend(jid, { text: '⚠️ Le quiz n’a pas pu démarrer. Réessaie avec Xquiz.' }).catch(() => {});
  }
}

function matchQuizCategory(text) {
  const n = normalizeLoose(text);
  if (!n) return null;
  if (n === 'multivers' || n === 'multiverse') return 'multivers';
  if (n === 'id' || n === 'identification') return 'id';
  if (n === 'idv' || n === 'id verse' || n === 'id univers' || n === 'id verses') return 'idv';
  if (n === 'cg' || n === 'culture generale' || n === 'culture g') return 'cg';
  return null;
}

// Messages normaux pendant un Sitri~Quiz : choix de catégorie / nombre, puis réponses
async function handleAutoQuizMessage(jid, message, text, sender) {
  const session = autoQuizzes.get(jid);
  if (!session) return false;

  if (isQuizBotEcho(message, text)) return true;

  if (session.stage === 'category') {
    if (!sameUser(sender, session.host)) return false;
    const category = matchQuizCategory(text);
    if (!category) return false;

    session.category = category;
    session.stage = 'level';

    const sent = await quizSend(jid, {
      text:
        `*╭─〔 ⌬ SITRI~QUIZ 〕*\n*│*\n` +
        `*├ ◈ ${AUTO_QUIZ_CATEGORIES[category].icon} ${AUTO_QUIZ_CATEGORIES[category].label}*\n` +
        `*│*\n*├ ◈ Quel niveau ?*\n*├ ◈ ${quizLevelsFor(category).map(l => `${AUTO_QUIZ_LEVELS[l].icon} ${AUTO_QUIZ_LEVELS[l].label}`).join(' • ')}*\n*│*\n` +
        `*├ ◈ Réponds à ce message avec le niveau*\n*╰━━━━━━━━━━━━━━━━━━━━━*`
    }, { quoted: message });
    session.promptId = sent?.key?.id || null;
    return true;
  }

  if (session.stage === 'level') {
    if (!sameUser(sender, session.host)) return false;
    let level = matchQuizLevel(text);
    if (!level) return false;
    if (!quizLevelsFor(session.category).includes(level)) level = 'moyen'; // ID / IDV : pas d'intermédiaire

    session.level = level;
    session.stage = 'count';

    const info = AUTO_QUIZ_LEVELS[level];
    const sent = await quizSend(jid, {
      text:
        `*╭─〔 ⌬ SITRI~QUIZ 〕*\n*│*\n` +
        `*├ ◈ ${AUTO_QUIZ_CATEGORIES[session.category].icon} ${AUTO_QUIZ_CATEGORIES[session.category].label} • ${info.icon} ${info.label}*\n` +
        `*│*\n*├ ◈ Combien de questions ?*\n*├ ◈ ${AUTO_QUIZ_COUNTS.join(' • ')}*\n*│*\n` +
        `*├ ◈ Réponds à ce message avec le nombre*\n*╰━━━━━━━━━━━━━━━━━━━━━*`
    }, { quoted: message });
    session.promptId = sent?.key?.id || null;
    return true;
  }

  if (session.stage === 'count') {
    if (!sameUser(sender, session.host)) return false;
    const match = String(text).trim().match(/^(10|20|30)\b/);
    if (!match) return false;

    session.total = Number(match[1]);
    session.stage = 'generating';
    if (session.setupTimer) {
      clearTimeout(session.setupTimer);
      session.setupTimer = null;
    }

    startAutoQuiz(session).catch(error =>
      logger.warn({ error: error?.message }, 'Sitri~Quiz : erreur au démarrage.')
    );
    return true;
  }

  if (session.stage === 'generating') return false;

  if (session.stage === 'running') {
    const trimmed = String(text || '').trim();
    const q = session.current;
    const long = q && q.type === 'text' && q.answerType === 'explication';
    const maxWords = long ? 25 : 8;
    const words = trimmed.split(/\s+/).length;
    if (!trimmed || words > maxWords || trimmed.length > (long ? 200 : 80)) return false;

    if (session.answered || !q) return true;

    if (isQuizAnswerCorrect(trimmed, q)) {
      await awardAutoQuizPoint(session, q, sender, message);
      return true;
    }

    // Réponses non reconnues d'emblée (traductions VO/VF/VOSTFR, formulations différentes) :
    // l'arbitre IA lit et analyse chaque réponse
    if (
      (q.type === 'text' || q.type === 'image') &&
      trimmed.length >= 3 &&
      (session.judging || 0) < 4 &&
      !isHedgedAnswer(trimmed, [q.answer, ...(q.alts || [])]) &&
      (q.answerType === 'explication' || !isLikelyTypo(trimmed, q))
    ) {
      if (session.judgeCacheFor !== q) {
        session.judgeCacheFor = q;
        session.judgeCache = new Set();
        session.judgingBy = new Set();
      }

      const cacheKey = normalizeLoose(trimmed);
      if (cacheKey && !session.judgeCache.has(cacheKey) && !session.judgingBy.has(sender)) {
        session.judgeCache.add(cacheKey);
        session.judgingBy.add(sender);
        session.judging = (session.judging || 0) + 1;

        judgeQuizAnswer(q, trimmed)
          .then(ok => (ok ? awardAutoQuizPoint(session, q, sender, message) : false))
          .catch(() => {})
          .finally(() => {
            session.judging = Math.max(0, (session.judging || 1) - 1);
            session.judgingBy?.delete(sender);
          });
      }
    }

    return true;
  }

  return false;
}

async function handleAutoQuizCommand(jid, message, command, args, ownerCommand) {
  const sender = getMessageSender(message);

  if (command === 'quiz') {
    if (autoQuizzes.has(jid)) {
      await sendReply(
        jid,
        '🧠 Un Sitri~Quiz est déjà en cours ici. L’animateur ou le créateur peut l’arrêter avec Xend.',
        message
      );
      return;
    }

    const emojiSession = await withQuizLock(jid, () => loadQuizSession(jid));
    if (emojiSession) {
      await sendReply(
        jid,
        '🧠 Un quiz avec émoji est déjà en cours ici. Termine-le avec Xtab (ou Xend) avant de lancer Xquiz.',
        message
      );
      return;
    }

    const session = {
      chatJid: jid,
      host: sender,
      stage: 'category',
      category: null,
      total: 0,
      questions: [],
      index: -1,
      current: null,
      answered: false,
      scores: {},
      lastAt: {},
      asked: 0,
      judging: 0,
      timer: null,
      hintTimer: null,
      nextTimer: null,
      setupTimer: null
    };
    autoQuizzes.set(jid, session);

    session.setupTimer = setTimeout(async () => {
      if (autoQuizzes.get(jid) !== session || !['category', 'level', 'count'].includes(session.stage)) return;
      autoQuizzes.delete(jid);
      await quizSend(jid, { text: '⌛ Quiz annulé : pas de réponse.' }).catch(() => {});
    }, AUTO_QUIZ_SETUP_TIMEOUT_MS);

    const lines = Object.values(AUTO_QUIZ_CATEGORIES).map(
      c => `*├ ◈ ${c.icon} ${c.label} : ${c.desc}*`
    );

    const sent = await quizSend(
      jid,
      {
        text:
          `*╭─〔 ⌬ SITRI~QUIZ 〕*\n*│*\n${lines.join('\n')}\n*│*\n` +
          `*├ ◈ Réponds à ce message avec la catégorie*\n*╰━━━━━━━━━━━━━━━━━━━━━*`
      },
      { quoted: message }
    );
    session.promptId = sent?.key?.id || null;
    return;
  }

  if (command === 'end') {
    const session = autoQuizzes.get(jid);
    if (session) {
      if (!(ownerCommand || sameUser(sender, session.host))) return;
      await finishAutoQuiz(session, { stopped: true });
      return;
    }

    const emojiSession = await withQuizLock(jid, () => loadQuizSession(jid));
    if (emojiSession) {
      const allowed = ownerCommand || (emojiSession.host && sameUser(sender, emojiSession.host));
      if (!allowed) return;
      await deleteQuizSession(jid);
      await sendReply(jid, '🛑 Quiz arrêté (sans classement).', message);
      return;
    }

    await sendReply(jid, '🧠 Aucun quiz en cours ici.', message);
  }
}

// ------------------------------------------------------------
// 26. ROUTEUR PRINCIPAL
// ------------------------------------------------------------

// ------------------------------------------------------------
// MODE KAYDEN : seul le propriétaire utilise le bot (Xkayon / Xkayoff)
// ------------------------------------------------------------

async function ensureBotFlagsLoaded() {
  if (botFlagsLoaded) return;
  if (botFlagsLoadPromise) return botFlagsLoadPromise;
  if (Date.now() - botFlagsLastTry < 30000) return;
  botFlagsLastTry = Date.now();

  botFlagsLoadPromise = (async () => {
    try {
      const res = await executeDbWithRetry({
        sql: "SELECT key, value FROM bot_flags WHERE key IN ('kayden_only', 'firewall')",
        args: []
      });
      for (const row of res.rows || []) {
        if (row.key === 'kayden_only') isKaydenOnly = String(row.value || '') === '1';
        if (row.key === 'firewall') firewallConfig.enabled = String(row.value || '') === '1';
      }
      botFlagsLoaded = true;
    } catch (error) {
      logger.warn({ error: error?.message }, 'Mode Kayden : lecture impossible.');
    } finally {
      botFlagsLoadPromise = null;
    }
  })();

  return botFlagsLoadPromise;
}

async function setKaydenOnly(enabled) {
  isKaydenOnly = enabled;
  botFlagsLoaded = true;
  try {
    await executeDbWithRetry({
      sql: `INSERT INTO bot_flags (key, value) VALUES ('kayden_only', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      args: [enabled ? '1' : '0']
    });
  } catch (error) {
    logger.warn({ error: error?.message }, 'Mode Kayden : sauvegarde impossible.');
  }
}

const KNOWN_COMMANDS = new Set([
  'chat', 'ai', 'ia', 'ask', 'cerveau', 'anime', 'police', 'syp', 'spy', 'synopsis', 'sypnosis', 'info',
  'daily', 'coins', 'p', 'rank', 'profil',
  'quiz', 'reponse',
  'img', 'play', 'video', 's', 'v', 'xi', 'reveal',
  'tag', 'tagall', 'htag', 'hidetag', 'onlyadmin', 'aud', 'audio', 'kick', 'add', 'annonce', 'clear',
  'on', 'off', 'restart', 'upt', 'menu', 'models', 'sc', 'tiktok', 'insta', 'mute', 'unmute', 'antilink', 'antispam', 'welcome', 'goodbye', 'remini', 'gpt', 'deepseek', 'gemini',
  'start', 'recap', 'tab', 'end', 'kayon', 'kayoff', 'resume', 'source', 'lens', 'voix', 'firewall', 'block', 'unblock', 'diag', 'stock'
]);

const COMMAND_ALIASES = { soundcloud: 'sc', instagram: 'insta', ig: 'insta', tt: 'tiktok', bloquer: 'block', debloquer: 'unblock', parefeu: 'firewall', antiban: 'firewall', ban: 'kick', spy: 'syp', synopsis: 'syp', sypnosis: 'syp', i: 'xi' };

async function processCommand(message) {
  const jid = message?.key?.remoteJid;

  if (!jid || jid === 'status@broadcast') return;

  // Modération de groupe (membre muet, liens, spam) : tous types de messages, avant toute commande
  if (isGroupJid(jid) && !message?.key?.fromMe) {
    const moderatedSender = getMessageSender(message);
    if (moderatedSender && (await enforceGroupModeration(jid, message, moderatedSender, extractText(message) || ''))) return;
  }

  const text = extractText(message);
  if (!text) {
    // Note vocale : transcription puis réponse en vocal (voir handleVoiceNote)
    try {
      await handleVoiceNote(jid, message);
    } catch (error) {
      logger.warn({ error: describeApiError(error) }, 'Note vocale non traitée.');
    }
    return;
  }

  const sender = getMessageSender(message);
  if (!sender) return;

  const earlyParsed = parseCommand(text);
  const earlyCommand = earlyParsed ? COMMAND_ALIASES[earlyParsed.command] || earlyParsed.command : null;
  const isKnownEarly = Boolean(earlyCommand && KNOWN_COMMANDS.has(earlyCommand));

  if (!isKnownEarly) {
    recordGroupLine(jid, message, sender, text);
  }

  if (!isKnownEarly) {
    try {
      if (await handleAutoQuizMessage(jid, message, text, sender)) return;
    } catch (error) {
      logger.warn({ error: error?.message }, 'Sitri~Quiz : message non traité.');
    }

    try {
      if (await handleQuizEmojiReply(jid, message, text)) return;
    } catch (error) {
      logger.warn({ error: error?.message }, 'Quiz points : émoji de réponse non traité.');
    }
  }

  if (!message.key?.fromMe) {
    updateMemoryFromMessage(sender, message?.pushName || '', text).catch(() => {});
    if (message?.pushName) {
      rememberWaName(sender, message.pushName).catch(() => {});
      const rawParticipant = message?.key?.participant || message?.key?.remoteJid || '';
      if (/@lid$/i.test(String(rawParticipant))) rememberWaName(rawParticipant, message.pushName).catch(() => {});
    }
    if (!isBotSleeping) {
      grantPassiveMessageXp(sender).catch(() => {});
    }
  }

  const parsed = parseCommand(text);

  if (!parsed) {
    if (
      message.key?.fromMe &&
      (text.startsWith('⌬') || text.includes('𝗦𝗜𝗧𝗥𝗜-𝗡𝗘𝗟') || text.includes('SITRI-NEL'))
    ) {
      return;
    }

    const isDirectNameCall = /^sitri[- ]?nel\b/i.test(text);
    const isDirectReplyToBot = isReplyToBotMessage(message) || isBotMentioned(message);

    if (isDirectNameCall || isDirectReplyToBot) {
      if (isGroupJid(jid)) {
        const allowed = await canUseOrdinaryGroupCommand(jid, sender);
        if (!allowed) {
          return;
        }
      }

      if (isDirectNameCall) {
        if (isBotSleeping) {
          return;
        }
        if (CONFIG.groqKey) {
          const cleanPrompt = text.replace(/^sitri[- ]?nel[\s,:-]*/i, '').trim() || 'Salut Sitri-Nel !';
          // Heure, date et météo : réponse instantanée, sans passer par l'IA
          const liveAnswer = await tryAnswerClockOrWeather(cleanPrompt).catch(() => null);
          const voiceIntent = liveAnswer ? null : detectVoiceIntent(cleanPrompt);
          if (liveAnswer) {
            if (voiceReplyChats.has(jid)) await sendVoiceReply(jid, liveAnswer, message);
            else await sendReply(jid, liveAnswer, message);
          } else if (voiceIntent) {
            await handleVoiceIntent(jid, message, sender, cleanPrompt, voiceIntent);
          } else if (voiceReplyChats.has(jid)) {
            // Mode vocal : 🗣️ sous le message, puis une note vocale courte (aucun texte)
            reactToMessage(jid, message, '🗣️').catch(() => {});
            const rawReply = await askGroq(
              `${cleanPrompt}\n\n(Réponds comme à l'oral : 1 à 4 phrases courtes et naturelles, sans liste, sans markdown.)`,
              jid,
              { senderJid: sender, pushName: message?.pushName || '' }
            );
            await sendVoiceReply(jid, rawReply, message);
          } else {
            await handleAICommand(jid, message, sender, 'chat', cleanPrompt);
          }
        }
        return;
      }

      if (isDirectReplyToBot) {
        const chatOn = await isChatModeEnabled(jid);
        if (chatOn && CONFIG.groqKey) {
          await handleAICommand(jid, message, sender, 'chat', text);
        }
      }
    }

    return;
  }

  const { args } = parsed;
  const command = COMMAND_ALIASES[parsed.command] || parsed.command;

  if (isFirewallSpam(sender)) return;

  if (!KNOWN_COMMANDS.has(command)) {
    logger.info({ command }, 'Commande inconnue ignorée');
    return;
  }

  logger.info(
    { command, jid, fromMe: Boolean(message.key?.fromMe) },
    'Commande reçue'
  );

  const ownerCommand =
    Boolean(message.key?.fromMe) ||
    isOwnerMessage(message) ||
    isOwner(message?.key?.participant) ||
    isOwner(message?.key?.participantPn) ||
    isOwner(message?.key?.remoteJidAlt);

  if (command === 'firewall') {
    if (!ownerCommand) {
      await sendReply(jid, '⛔ Cette commande est réservée à KAY≈DEN.', message);
      return;
    }
    const sub = String(args || '').trim().toLowerCase();
    if (sub === 'on') {
      await setFirewallEnabled(true);
      await sendReply(jid, '🛡️ *Pare-feu Anti-Ban ACTIVÉ*\nDélais humains, anti-spam et ralentissement automatique actifs.', message);
    } else if (sub === 'off') {
      await setFirewallEnabled(false);
      await sendReply(jid, '⚠️ *Pare-feu Anti-Ban DÉSACTIVÉ*\nLe bot envoie sans pause : risque de bannissement plus élevé.', message);
    } else {
      await sendReply(jid, firewallStatusText(), message);
    }
    return;
  }

  if (command === 'diag') {
    if (!ownerCommand) {
      await sendReply(jid, '⛔ Cette commande est réservée à KAY≈DEN.', message);
      return;
    }
    await handleDiagCommand(jid, message);
    return;
  }

  if (command === 'stock') {
    if (!ownerCommand) {
      await sendReply(jid, '⛔ Cette commande est réservée à KAY≈DEN.', message);
      return;
    }
    await handleStockCommand(jid, message);
    return;
  }

  if (command === 'block' || command === 'unblock') {
    if (!ownerCommand) {
      await sendReply(jid, '⛔ Cette commande est réservée à KAY≈DEN.', message);
      return;
    }

    let target = getKickTargetJid(message, args);
    const privateChat = !target && !isGroupJid(jid);
    if (privateChat) target = jid;

    if (!target) {
      await sendReply(
        jid,
        'Réponds au message de la personne, mentionne-la (@) ou écris son numéro : Xblock 229XXXXXXXX\n(en privé, Xblock bloque la personne avec qui tu discutes)',
        message
      );
      return;
    }

    if (isBotParticipant(target) || isOwner(target)) {
      await sendReply(jid, '⛔ Impossible de bloquer ce compte.', message);
      return;
    }

    const blocking = command === 'block';

    // En privé, on confirme AVANT de bloquer (après, le message ne partirait plus)
    if (privateChat && blocking) {
      await sendReply(jid, '🚫 Contact bloqué. Pense aussi à le signaler dans WhatsApp (Signaler) pour que WhatsApp puisse agir sur son compte.', message);
    }

    try {
      await sock.updateBlockStatus(target, blocking ? 'block' : 'unblock');
      if (!(privateChat && blocking)) {
        await sendReply(
          jid,
          blocking
            ? '🚫 Contact bloqué : il ne peut plus écrire au bot. Pense aussi à le signaler dans WhatsApp (Signaler) pour que WhatsApp puisse agir sur son compte.'
            : '✅ Contact débloqué.',
          message
        );
      }
    } catch (error) {
      logger.warn({ error: error?.message }, 'Xblock : échec.');
      await sendReply(jid, '⚠️ WhatsApp n’a pas pu exécuter le blocage pour ce contact.', message);
    }
    return;
  }

  if (command === 'voix') {
    const sub = String(args || '').trim().toLowerCase();
    if (sub === 'on') {
      voiceReplyChats.add(jid);
      // Juste une réaction 🗣️, pas de texte
      if (!(await reactToMessage(jid, message, '🗣️'))) await sendReply(jid, '🗣️', message);
      return;
    }
    if (sub === 'off') {
      voiceReplyChats.delete(jid);
      if (!(await reactToMessage(jid, message, '🔇'))) await sendReply(jid, '🔇', message);
      return;
    }
    if (sub === 'info') {
      await sendReply(
        jid,
        `🎙️ *Voix de Sitri-Nel*\n• Dernier vocal : ${lastVoiceEngine}\n• ElevenLabs : ${elevenLabsConfigured() ? (elevenLabsAvailable() ? 'actif' : `en pause (${elevenLastError || 'erreur'})`) : 'non configuré (ELEVENLABS_API_KEY + ELEVENLABS_VOICE_ID)'} • caractères envoyés depuis le démarrage : ${elevenCharsUsed}\n• Voix demandées : ${VOICE_CONFIG.names.join(' > ')}\n• Hauteur : ${VOICE_CONFIG.pitch} Hz • Vitesse : ${VOICE_CONFIG.rate} %\n• Réglages : VOICE_NAME, VOICE_PITCH_HZ, VOICE_RATE_PCT (VOICE_FX=0 désactive le traitement du son)`,
        message
      );
      return;
    }
    if (!String(args || '').trim()) {
      await sendReply(jid, '🎙️ Utilisation :\n• *Xvoix <texte>* (je lis ton texte)\n• *Xvoix on* / *Xvoix off*\n• *Xvoix info* (quelle voix est utilisée)', message);
      return;
    }
    await sendVoiceReply(jid, String(args).trim(), message);
    return;
  }

  if (command === 'resume') {
    await handleResumeCommand(jid, message, sender, args);
    return;
  }

  if (command === 'source') {
    await handleSourceCommand(jid, message, sender);
    return;
  }

  if (command === 'lens') {
    await handleLensCommand(jid, message, sender, args, Boolean(parsed.bare));
    return;
  }

  if (command === 'menu') {
    await sendOfficialImageWithText(jid, getMenu(), message);
    return;
  }

  if (command === 'info') {
    await sendOfficialImageWithText(jid, getInfo(), message);
    return;
  }

  if (!isGroupJid(jid) && (command === 'aud' || command === 'audio')) {
    await handleAudioToggle(jid, message, args);
    return;
  }

  if (isGroupJid(jid)) {
    const handled = await handleGroupCommand(jid, message, sender, command, args);
    if (handled) return;
  }

  if (command === 'off') {
    if (!ownerCommand) {
      await sendReply(jid, '⛔ Cette commande est réservée à KAY≈DEN.', message);
      return;
    }

    isBotSleeping = true;
    await sendReply(
      jid,
      '💤 𝗦𝗜𝗧𝗥𝗜-𝗡𝗘𝗟 𝗘𝗡 𝗩𝗘𝗜𝗟𝗟𝗘\nJe me mets en pause. Utilise Xon pour me réveiller.',
      message
    );
    return;
  }

  if (command === 'on') {
    if (!ownerCommand) {
      await sendReply(jid, '⛔ Cette commande est réservée à KAY≈DEN.', message);
      return;
    }

    isBotSleeping = false;
    await sendReply(
      jid,
      '⚡ 𝗦𝗜𝗧𝗥𝗜-𝗡𝗘𝗟 𝗥𝗘́𝗩𝗘𝗜𝗟𝗟𝗘́𝗘\nJe suis de nouveau active et prête !',
      message
    );
    return;
  }

  if (command === 'restart') {
    if (!ownerCommand) {
      await sendReply(jid, '⛔ Cette commande est réservée à KAY≈DEN.', message);
      return;
    }

    await sendReply(
      jid,
      '⌁ Redémarrage demandé par KAY≈DEN.',
      message
    );

    isShuttingDown = true;

    setTimeout(async () => {
      await releaseInstanceLock();
      process.exit(1);
    }, 1000);

    return;
  }

  if (command === 'kayon' || command === 'kayoff') {
    if (!ownerCommand) return;

    const enable = command === 'kayon';
    await setKaydenOnly(enable);
    await sendReply(
      jid,
      enable
        ? '🔒 𝗠𝗢𝗗𝗘 𝗞𝗔𝗬𝗗𝗘𝗡 𝗔𝗖𝗧𝗜𝗩𝗘́\nJe n’obéis plus qu’à toi, dans tous les groupes et en privé. Xkayoff pour me rendre aux autres.'
        : '🔓 𝗠𝗢𝗗𝗘 𝗞𝗔𝗬𝗗𝗘𝗡 𝗗𝗘́𝗦𝗔𝗖𝗧𝗜𝗩𝗘́\nTout le monde peut de nouveau me parler.',
      message
    );
    return;
  }

  if (isBotSleeping) {
    return;
  }

  if (command === 'quiz' || command === 'end') {
    await handleAutoQuizCommand(jid, message, command, args, ownerCommand);
    return;
  }

  if (['start', 'recap', 'tab'].includes(command)) {
    await handleQuizPointsCommand(jid, message, command, args, ownerCommand);
    return;
  }

  if (isGroupJid(jid) && !['upt', 'menu', 'info'].includes(command)) {
    const allowed = await canUseOrdinaryGroupCommand(jid, sender);

    if (!allowed) {
      await sendReply(
        jid,
        '⛔ Le mode Only Admin est activé. Cette commande est réservée aux administrateurs du groupe et au propriétaire.',
        message
      );
      return;
    }
  }

  if (command === 'models') {
    if (!ownerCommand) {
      await sendReply(jid, '⛔ Cette commande est réservée à KAY≈DEN.', message);
      return;
    }

    const activeAiInfo = CONFIG.groqKey
      ? `Groq actif : ${CONFIG.groqModel}`
      : 'Groq non configuré';

    const ids = CONFIG.groqKey ? await listGroqModels() : [];

    await sendReply(
      jid,
      `🔎 Configuration IA\n\n${activeAiInfo}\n\nModèles Groq (${ids.length}) :\n${ids.slice(0, 15).join('\n')}`.trim(),
      message
    );
    return;
  }

  if (command === 'upt') {
    await sendReply(jid, getUptimeText(), message);
    return;
  }

  if (command === 'reveal') {
    await revealViewOnceMessage(jid, message);
    return;
  }

  if (command === 's') {
    await convertImageToSticker(jid, message);
    return;
  }

  if (command === 'v') {
    await revealViewOnceMessage(jid, message);
    return;
  }

  if (command === 'xi') {
    await convertStickerToImage(jid, message);
    return;
  }

  if (command === 'play' || command === 'video') {
    await handlePlayOrVideoCommand(jid, message, command, args);
    return;
  }

  if (command === 'sc') {
    await handleSoundcloudCommand(jid, message, args);
    return;
  }

  if (command === 'tiktok' || command === 'insta') {
    await handleSocialVideoCommand(jid, message, command, args);
    return;
  }

  if (command === 'remini') {
    await handleReminiCommand(jid, message);
    return;
  }

  if (command === 'gpt' || command === 'deepseek' || command === 'gemini') {
    await handleModelCommand(jid, message, command, args);
    return;
  }

  if (await handleEconomyCommand(jid, message, sender, command)) return;
  if (await handleQuizCommand(jid, message, sender, command, args)) return;
  if (await handleAICommand(jid, message, sender, command, args)) return;
  if (await handleMediaCommand(jid, message, command, args)) return;
}

async function handleIncomingMessage(message) {
  if (!message?.key?.id) return;

  const timestamp = Number(message.messageTimestamp || 0) * 1000;

  if (timestamp && Date.now() - timestamp > CONFIG.maxMessageAge) {
    logger.info(
      { ageSeconds: Math.round((Date.now() - timestamp) / 1000) },
      'Message ignoré : trop ancien'
    );
    return;
  }

  if (hasProcessedMessage(message)) return;

  const requestId = getMessageDedupKey(message);
  if (!requestId || activeRequests.has(requestId)) return;

  activeRequests.add(requestId);

  try {
    await processCommand(message);
  } catch (error) {
    logger.error(
      { error: error?.message || String(error), messageId: requestId },
      'Erreur pendant le traitement du message.'
    );

    const jid = message?.key?.remoteJid;

    if (jid && sock) {
      try {
        await sendReply(
          jid,
          '⚠️ Une erreur est survenue pendant le traitement de cette commande. Réessaie dans quelques instants.',
          message
        );
      } catch (sendError) {
        logger.error({ error: sendError?.message }, 'Impossible d’envoyer le message d’erreur.');
      }
    }
  } finally {
    activeRequests.delete(requestId);
  }
}

// ------------------------------------------------------------
// 26 bis. VERROU : UNE SEULE INSTANCE CONNECTÉE À LA FOIS
// ------------------------------------------------------------

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const INSTANCE_ID = `${process.pid}-${Date.now()}`;
const LOCK_TTL_MS = 45000;

const LOCK_SQL = `INSERT INTO bot_lock (id, owner, expires_at)
  VALUES ('main', ?, ?)
  ON CONFLICT(id) DO UPDATE SET
    owner = excluded.owner,
    expires_at = excluded.expires_at
  WHERE bot_lock.expires_at <= ? OR bot_lock.owner = excluded.owner
  RETURNING owner`;

async function tryTakeLock() {
  const now = Date.now();

  const result = await executeDbWithRetry({
    sql: LOCK_SQL,
    args: [INSTANCE_ID, now + LOCK_TTL_MS, now]
  });

  return result.rows.length > 0;
}

async function acquireInstanceLock() {
  for (;;) {
    if (await tryTakeLock()) {
      logger.info('Verrou obtenu : cette instance est la seule connectée.');
      return;
    }

    logger.warn('Une autre instance du bot est déjà active (verrou). Attente avant de se connecter...');
    await sleep(5000);
  }
}

async function renewInstanceLock() {
  if (isShuttingDown) return;

  try {
    if (!(await tryTakeLock())) {
      logger.error('Verrou perdu : une autre instance a pris la main. Arrêt de celle-ci.');
      process.exit(1);
    }
  } catch (error) {
    logger.warn({ error: error?.message }, 'Renouvellement du verrou impossible pour le moment.');
  }
}

async function releaseInstanceLock() {
  try {
    await Promise.race([
      db.execute({
        sql: "DELETE FROM bot_lock WHERE id = 'main' AND owner = ?",
        args: [INSTANCE_ID]
      }),
      sleep(3000)
    ]);
  } catch {
    // Le verrou expirera tout seul.
  }
}

// Réinitialisation de la session WhatsApp : ajoute la variable RESET_SESSION (par ex. 1, puis 2 la fois suivante).
// Le bot efface l'ancienne session UNE SEULE FOIS pour cette valeur, puis demande un nouveau jumelage.
async function applySessionResetRequest() {
  const requested = cleanEnv(process.env.RESET_SESSION);
  if (!requested) return;

  try {
    const res = await executeDbWithRetry({
      sql: "SELECT value FROM bot_flags WHERE key = 'session_reset'",
      args: []
    });
    if (String(res.rows?.[0]?.value || '') === requested) return;

    logger.warn(`RESET_SESSION=${requested} : effacement de l'ancienne session WhatsApp.`);
    await clearAuthState();

    await executeDbWithRetry({
      sql: `INSERT INTO bot_flags (key, value) VALUES ('session_reset', ?)
            ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
      args: [requested]
    });
  } catch (error) {
    logger.error({ error: error?.message }, 'RESET_SESSION : échec.');
  }
}

// ------------------------------------------------------------
// 27. CONNEXION WHATSAPP : PAIRING CODE ET RECONNEXION
// ------------------------------------------------------------

let reconnectTimer = null;
let startPromise = null;
let pairingRequested = false;
let reconnectAttempts = 0;
let loggedOutCount = 0;

const RECONNECT_DELAY = 5000;

let pairingTimer = null;
let pairingCodeText = '';
let pairingCodeAt = 0;
let pairingShownAt = 0;

function stopPairingTimer() {
  if (pairingTimer) {
    clearInterval(pairingTimer);
    pairingTimer = null;
  }

  pairingCodeText = '';
  pairingCodeAt = 0;
  pairingShownAt = 0;
}

function showPairingCode(code, ageMs) {
  pairingShownAt = Date.now();
  const left = Math.max(0, Math.round((CONFIG.pairingRefreshMs - ageMs) / 1000));

  // Lignes courtes : le code reste lisible dans les logs Railway sur téléphone (pas de cadre qui déborde)
  console.log('');
  console.log('=== PAIRING CODE ===');
  console.log('');
  console.log(code);
  console.log('');
  console.log(`Valable encore ~${left} s`);
  console.log(`Numéro utilisé : ${CONFIG.pairingNumber}`);
  console.log('Ouvre WhatsApp AVANT, entre ce code vite.');
  console.log('====================');
  console.log('');

  logger.info(`CODE DE JUMELAGE : ${code} (valable encore ~${left} s)`);
}

async function requestPairingCode(socket) {
  if (!socket || socket !== sock) return;

  if (socket.authState?.creds?.registered || socket.authState?.creds?.me) {
    stopPairingTimer();
    return;
  }

  if (!CONFIG.pairingNumber) {
    logger.error('PAIRING_NUMBER absent. Ajoute-le dans les variables Railway (ex : 229XXXXXXXX).');
    return;
  }

  const age = Date.now() - pairingCodeAt;

  if (pairingCodeText && age < CONFIG.pairingRefreshMs) {
    if (Date.now() - pairingShownAt >= 25000) showPairingCode(pairingCodeText, age);
    return;
  }

  const custom = CONFIG.pairingCode.length === 8 ? CONFIG.pairingCode : '';

  try {
    const rawCode = custom
      ? await socket.requestPairingCode(CONFIG.pairingNumber, custom)
      : await socket.requestPairingCode(CONFIG.pairingNumber);

    if (custom && String(rawCode).toUpperCase() !== custom) {
      logger.warn('Cette version de Baileys ignore PAIRING_CODE : un code aléatoire est utilisé.');
    }

    pairingCodeText = String(rawCode).match(/.{1,4}/g)?.join('-') || String(rawCode);
    pairingCodeAt = Date.now();

    showPairingCode(pairingCodeText, 0);
  } catch (error) {
    pairingRequested = false;
    logger.error({ error: error?.message || String(error) }, 'Échec de la génération du pairing code.');
  }
}

function scheduleReconnect(minDelay = 0) {
  if (isShuttingDown) return;
  if (reconnectTimer) return;

  reconnectAttempts++;

  const delay = Math.max(
    minDelay,
    Math.min(RECONNECT_DELAY * reconnectAttempts, 30000)
  );

  logger.warn(`Nouvelle tentative de connexion dans ${delay / 1000} secondes.`);

  reconnectTimer = setTimeout(async () => {
    reconnectTimer = null;

    try {
      await startBot();
    } catch (error) {
      logger.error({ error: error?.message }, 'Échec de la reconnexion.');
      scheduleReconnect();
    }
  }, delay);
}

async function startBot() {
  if (isShuttingDown) return;
  if (startPromise) return startPromise;

  startPromise = (async () => {
    connectionStatus = 'Connexion en cours';
    pairingRequested = false;

    logger.info('Initialisation de Sitri-Nel...');

    await initDatabase();
    await applySessionResetRequest();

    const { state, saveCreds } = USE_TURSO
      ? await useDatabaseAuthState()
      : await useMultiFileAuthState(SESSION_DIR);

    let version;

    try {
      if (typeof Baileys.fetchLatestWaWebVersion === 'function') {
        const web = await Baileys.fetchLatestWaWebVersion({});
        if (web?.isLatest && Array.isArray(web.version) && web.version.length === 3) version = web.version;
      }
    } catch (error) {
      logger.warn({ error: error?.message }, 'Version WhatsApp Web non récupérée, essai avec la liste Baileys.');
    }

    try {
      if (!version && typeof Baileys.fetchLatestBaileysVersion === 'function') {
        const latest = await Baileys.fetchLatestBaileysVersion();
        version = latest?.version;
      }
    } catch (error) {
      logger.warn({ error: error?.message }, 'Version WhatsApp non récupérée, valeur par défaut utilisée.');
    }

    logger.info({ version: version ? version.join('.') : 'défaut' }, 'Version WhatsApp utilisée.');

    const keys =
      typeof Baileys.makeCacheableSignalKeyStore === 'function'
        ? Baileys.makeCacheableSignalKeyStore(state.keys, baileysLogger)
        : state.keys;

    const browser =
      Baileys.Browsers && typeof Baileys.Browsers.ubuntu === 'function'
        ? Baileys.Browsers.ubuntu('Chrome')
        : ['Ubuntu', 'Chrome', '22.04.4'];

    const recentMessages = new Map();
    const rememberMessage = msg => {
      const id = msg?.key?.id;
      if (!id || !msg?.message) return;
      recentMessages.set(id, msg.message);
      if (recentMessages.size > 1000) {
        recentMessages.delete(recentMessages.keys().next().value);
      }
    };

    const socket = makeWASocket({
      ...(version ? { version } : {}),
      auth: { creds: state.creds, keys },
      logger: baileysLogger,
      browser,
      connectTimeoutMs: 60000,
      defaultQueryTimeoutMs: 60000,
      keepAliveIntervalMs: 25000,
      qrTimeout: 300000,
      retryRequestDelayMs: 500,
      printQRInTerminal: false,
      syncFullHistory: false,
      // Désactive explicitement la synchronisation d'historique (mesure de sécurité Baileys).
      shouldSyncHistoryMessage: () => false,
      markOnlineOnConnect: false,
      generateHighQualityLinkPreview: false,
      getMessage: async key => {
        if (!key?.id) return undefined;
        return recentMessages.get(key.id) || undefined;
      }
    });

    const rawSend = socket.sendMessage.bind(socket);

    socket.sendMessage = async (jid, content, options) => {
      if (content && typeof content === 'object' && content.audio && content.ptt && (await isAudioOff(jid))) {
        logger.info({ jid }, 'Vocal bloqué : audio coupé (Xaud off).');
        return undefined;
      }

      await applyFirewallDelay(socket, jid, content);

      // L'identifiant est choisi AVANT l'envoi : le bot reconnaît ainsi ses propres messages (vocaux compris)
      let sendOptions = options;
      try {
        const messageId = options?.messageId || (typeof Baileys.generateMessageID === 'function' ? Baileys.generateMessageID() : '');
        if (messageId) {
          rememberBotSentId(messageId);
          sendOptions = { ...(options || {}), messageId };
        }
      } catch {}

      if (content && typeof content === 'object') {
        const { __raw, ...rest } = content;
        const next = { ...rest };

        if (!__raw) {
          if (typeof next.text === 'string') next.text = styleText(next.text);
          if (typeof next.caption === 'string') next.caption = styleText(next.caption);
        }

        return rawSend(jid, next, sendOptions);
      }

      return rawSend(jid, content, sendOptions);
    };

    sock = socket;

    socket.ev.on('creds.update', async () => {
      if (socket !== sock || isShuttingDown) return;
      try {
        await saveCreds();
      } catch (error) {
        logger.error({ error: error?.message }, 'Impossible de sauvegarder la session.');
      }
    });

    const triggerPairingFlow = async () => {
      if (state.creds.registered || pairingTimer || pairingRequested) return;
      pairingRequested = true;
      await sleep(2500);
      if (socket !== sock || state.creds.registered || isShuttingDown) return;
      await requestPairingCode(socket);
      pairingTimer = setInterval(() => requestPairingCode(socket), 10000);
    };

    socket.ev.on('connection.update', async update => {
      // Ignore les événements tardifs d'une ancienne socket après reconnexion.
      if (socket !== sock || isShuttingDown) return;
      const { connection, lastDisconnect, qr } = update;

      if ((qr || connection === 'connecting') && !state.creds.registered && !pairingTimer) {
        triggerPairingFlow().catch(err =>
          logger.error({ error: err?.message }, 'Erreur lors du lancement du pairing code.')
        );
      }

      if (connection === 'connecting') {
        connectionStatus = 'Connexion en cours';
        logger.info('Connexion à WhatsApp...');
      }

      if (connection === 'open') {
        connectionStatus = 'Connecté';
        stopPairingTimer();
        reconnectAttempts = 0;
        loggedOutCount = 0;
        pairingRequested = true;

        botJid = normalizeJid(socket.user?.id || '');
        botLid = normalizeJid(socket.user?.lid || socket.authState?.creds?.me?.lid || '');
        botNumber = getNumber(botJid);

        logger.info(`Sitri-Nel connecté : ${botNumber || botJid}`);

        console.log('\n⌬ SITRI-NEL EST EN LIGNE\n');
      }

      if (connection === 'close') {
        connectionStatus = 'Déconnecté';
        stopPairingTimer();

        const statusCode = lastDisconnect?.error?.output?.statusCode;

        logger.warn(`Connexion fermée. Code : ${statusCode || 'inconnu'}`);

        if (sock === socket) sock = null;
        if (isShuttingDown) return;

        if (statusCode === DisconnectReason.loggedOut) {
          loggedOutCount++;

          if (loggedOutCount < 2) {
            logger.warn('Déconnexion 401 : nouvel essai avec la même session avant tout nettoyage.');
            scheduleReconnect(15000);
            return;
          }

          connectionStatus = 'Session invalide : nouveau jumelage';
          loggedOutCount = 0;

          logger.error('Session WhatsApp invalide (401 répété). Nettoyage et nouveau jumelage.');

          await clearAuthState();
          scheduleReconnect(10000);
          return;
        }

        if (statusCode === DisconnectReason.connectionReplaced) {
          logger.warn('Session remplacée par une autre connexion.');
          scheduleReconnect(30000);
          return;
        }

        scheduleReconnect();
      }
    });

    socket.ev.on('messages.upsert', async event => {
      // Une ancienne socket ne doit jamais traiter les messages après remplacement.
      if (socket !== sock || isShuttingDown) return;
      if (!event?.messages?.length) return;

      // Baileys recommande d'ignorer les upserts portant un requestId :
      // ils peuvent provenir d'un mécanisme de renvoi / synchronisation et ne sont pas
      // des messages entrants fiables à router comme des commandes utilisateur.
      if (event.requestId) {
        logger.warn({ type: event.type }, 'Événement messages.upsert ignoré : requestId présent.');
        return;
      }

      const firstKey = event.messages[0]?.key || {};

      logger.info(
        {
          type: event.type,
          count: event.messages.length,
          jid: firstKey.remoteJid,
          fromMe: firstKey.fromMe,
          participant: firstKey.participant
        },
        'Événement de messages reçu'
      );

      // Seuls les messages reçus en temps réel déclenchent des commandes.
      // Les événements "append" correspondent au chargement/rattrapage d'historique.
      if (event.type !== 'notify') return;

      for (const message of event.messages) {
        if (socket !== sock || isShuttingDown) break;
        if (!message?.message || !message?.key?.id || !message?.key?.remoteJid) continue;

        // Mode Kayden : tous les messages des autres sont ignorés, partout
        await ensureBotFlagsLoaded();
        if (isKaydenOnly && !isOwnerMessage(message)) continue;

        const quizReaction = unwrapContent(message)?.reactionMessage;
        if (quizReaction) {
          applyQuizReaction({
            chatJid: message.key?.remoteJid,
            targetKey: quizReaction.key,
            emoji: quizReaction.text,
            byJid: getMessageSender(message)
          }).catch(error =>
            logger.warn({ error: error?.message }, 'Quiz points : réaction non traitée.')
          );
          continue;
        }

        rememberMessage(message);
        try {
          await handleIncomingMessage(message);
        } catch (error) {
          logger.error({ error: error?.message }, 'Erreur de réception du message.');
        }
      }
    });

    socket.ev.on('group-participants.update', event => {
      handleGroupParticipantsUpdate(event).catch(() => {});
    });

    const onContacts = contacts => {
      try {
        for (const contact of contacts || []) {
          const name = contact?.notify || contact?.verifiedName || '';
          if (!name) continue;
          if (contact.id) rememberWaName(contact.id, name, { persist: false }).catch(() => {});
          if (contact.phoneNumber) rememberWaName(contact.phoneNumber, name, { persist: false }).catch(() => {});
          if (contact.lid) rememberWaName(contact.lid, name, { persist: false }).catch(() => {});
        }
      } catch {}
    };
    socket.ev.on('contacts.upsert', onContacts);
    socket.ev.on('contacts.update', onContacts);

    socket.ev.on('messages.reaction', async events => {
      if (socket !== sock || isShuttingDown) return;
      for (const item of events || []) {
        if (socket !== sock || isShuttingDown) break;
        try {
          // Baileys place la clé du message de l'auteur de la réaction dans reaction.key;
          // item.key reste la clé du message auquel on a réagi.
          const reactorKey = item?.reaction?.key || {};
          const byJid = getMessageSender({
            key: { ...reactorKey, remoteJid: reactorKey.remoteJid || item?.key?.remoteJid }
          });

          await ensureBotFlagsLoaded();
          if (isKaydenOnly && !isOwner(byJid)) continue;

          await applyQuizReaction({
            chatJid: item?.key?.remoteJid,
            targetKey: item?.key,
            emoji: item?.reaction?.text,
            byJid
          });
        } catch (error) {
          logger.warn({ error: error?.message }, 'Quiz points : réaction non traitée.');
        }
      }
    });

    logger.info('Écoute des événements WhatsApp activée.');
  })();

  try {
    await startPromise;
  } finally {
    startPromise = null;
  }
}

// ------------------------------------------------------------
// 28. ARRÊT PROPRE ET PROTECTION CONTRE LES CRASHS
// ------------------------------------------------------------

async function shutdown(signal, exitCode = 0) {
  if (isShuttingDown) return;

  isShuttingDown = true;
  connectionStatus = 'Arrêt en cours';

  logger.warn(`Arrêt demandé : ${signal}`);

  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }

  try {
    if (sock?.ws) sock.ws.close();
  } catch (error) {
    logger.error({ error: error?.message }, 'Erreur pendant la fermeture WhatsApp.');
  }

  connectionStatus = 'Arrêté';

  await releaseInstanceLock();
  process.exit(exitCode);
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

process.on('unhandledRejection', reason => {
  logger.error({ error: reason?.message || String(reason) }, 'Promesse rejetée non gérée.');
});

process.on('uncaughtException', error => {
  logger.error(
    { error: error?.message || String(error) },
    'Exception non gérée : arrêt propre et redémarrage nécessaires.'
  );
  if (isShuttingDown) {
    process.exit(1);
    return;
  }
  shutdown('uncaughtException', 1).catch(shutdownError => {
    logger.error({ error: shutdownError?.message || String(shutdownError) }, 'Arrêt fatal incomplet.');
    process.exit(1);
  });
});

// ------------------------------------------------------------
// 29. LANCEMENT
// ------------------------------------------------------------

const BOOT_DELAY_MS = Number(process.env.BOOT_DELAY_MS || 3000);

async function boot() {
  for (;;) {
    try {
      await initDatabase();
      await acquireInstanceLock();
      break;
    } catch (error) {
      logger.error(
        { error: error?.message || String(error) },
        'Démarrage : base de données indisponible, nouvel essai dans 5 secondes.'
      );
      await sleep(5000);
    }
  }

  setInterval(renewInstanceLock, 15000);
  startQuizReserveWorker();

  try {
    await startBot();
  } catch (error) {
    logger.error({ error: error?.message || String(error) }, 'Impossible de démarrer Sitri-Nel.');
    scheduleReconnect();
  }
}

logger.info(`Démarrage dans ${BOOT_DELAY_MS / 1000} secondes...`);

setTimeout(boot, BOOT_DELAY_MS);
