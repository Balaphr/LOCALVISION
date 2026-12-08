/**
 * DriveSelf Persistent JSON Store + Luxury Seed Catalog + scrypt Auth
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { defaultStorageConfig } from './cloud_storage.js';

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password, stored) {
  if (!stored || !stored.includes(':')) return false;
  const [salt, hashHex] = stored.split(':');
  const derived = crypto.scryptSync(password, salt, 64);
  const target = Buffer.from(hashHex, 'hex');
  if (derived.length !== target.length) return false;
  return crypto.timingSafeEqual(derived, target);
}

export function hashApiKey(rawKey) {
  return crypto.createHash('sha256').update(rawKey).digest('hex');
}

function fileSizeOr(filePath, fallback = 0) {
  try {
    return fs.statSync(filePath).size;
  } catch {
    return fallback;
  }
}

function buildSeedMedia(mediaDir, thumbsDir) {
  const now = Date.now();
  const defs = [
    {
      id: 'ds-reel-aurora',
      title: 'Aurora Borealis — Arctic Fjord Odyssey',
      description: 'Emerald and violet solar curtains gliding above mirror-still Norwegian fjord waters under an infinite starfield.',
      type: 'video',
      mimeType: 'video/webm',
      storedName: 'reel_aurora_odyssey.webm',
      originalName: 'aurora-borealis-fjord-odyssey.webm',
      thumbName: 'reel_aurora_odyssey.jpg',
      width: 960,
      height: 540,
      duration: 5,
      albumId: 'alb-cinema',
      featured: true,
      featuredOrder: 1,
      favorite: true,
      tags: ['aurora', 'cinema', '4k-master', 'norway', 'loop'],
      camera: 'ARRI Alexa 35 · 24mm f/1.4',
      location: 'Lofoten, Norway',
      views: 4280,
      createdAt: new Date(now - 1000 * 60 * 35).toISOString(),
    },
    {
      id: 'ds-reel-tokyo',
      title: 'Tokyo Midnight — Neon Rain Symphony',
      description: 'Rain-drenched reflections shimmering across Shinjuku corridors in warm amber, cyan, and magenta neon.',
      type: 'video',
      mimeType: 'video/webm',
      storedName: 'reel_tokyo_midnight.webm',
      originalName: 'tokyo-midnight-neon-rain.webm',
      thumbName: 'reel_tokyo_midnight.jpg',
      width: 960,
      height: 540,
      duration: 5,
      albumId: 'alb-neon',
      featured: true,
      featuredOrder: 2,
      favorite: true,
      tags: ['tokyo', 'neon', 'rain', 'cyberpunk', 'night'],
      camera: 'Sony FX6 · 35mm Anamorphic',
      location: 'Shinjuku, Tokyo',
      views: 3890,
      createdAt: new Date(now - 1000 * 60 * 90).toISOString(),
    },
    {
      id: 'ds-reel-golden',
      title: 'Golden Horizon — Volcanic Ocean Cliffs',
      description: 'Low golden-hour sunbeams sweeping over dramatic basalt sea cliffs and mist-veiled Atlantic surf.',
      type: 'video',
      mimeType: 'video/webm',
      storedName: 'reel_golden_horizon.webm',
      originalName: 'golden-horizon-ocean-cliffs.webm',
      thumbName: 'reel_golden_horizon.jpg',
      width: 960,
      height: 540,
      duration: 5,
      albumId: 'alb-travel',
      featured: true,
      featuredOrder: 3,
      favorite: false,
      tags: ['ocean', 'golden-hour', 'aerial', 'drone', 'iceland'],
      camera: 'Inspire 3 · X9-8K Air',
      location: 'Reynisfjara, Iceland',
      views: 3150,
      createdAt: new Date(now - 1000 * 60 * 180).toISOString(),
    },
    {
      id: 'ds-reel-cosmos',
      title: 'Orbital Cosmos — Gold & Violet Nebula',
      description: 'Slow deep-space drift across ionized stardust ribbons, luminous gold filaments, and distant star clusters.',
      type: 'video',
      mimeType: 'video/webm',
      storedName: 'reel_orbital_cosmos.webm',
      originalName: 'orbital-cosmos-nebula-drift.webm',
      thumbName: 'reel_orbital_cosmos.jpg',
      width: 960,
      height: 540,
      duration: 5,
      albumId: 'alb-studio',
      featured: true,
      featuredOrder: 4,
      favorite: true,
      tags: ['space', 'nebula', 'abstract', 'ambient', 'hdr'],
      camera: 'RED V-Raptor · Optical Plate',
      location: 'Deep Space Plate IV',
      views: 5120,
      createdAt: new Date(now - 1000 * 60 * 240).toISOString(),
    },
    {
      id: 'ds-reel-prism',
      title: 'Obsidian Prism — Luxury Glass Refraction',
      description: 'Caustic spectral gold and ultraviolet light sweeping over floating dark architectural crystal.',
      type: 'video',
      mimeType: 'video/webm',
      storedName: 'reel_prism_refraction.webm',
      originalName: 'obsidian-prism-refraction.webm',
      thumbName: 'reel_prism_refraction.jpg',
      width: 960,
      height: 540,
      duration: 5,
      albumId: 'alb-studio',
      featured: false,
      featuredOrder: 99,
      favorite: true,
      tags: ['prism', 'luxury', 'macro', 'studio', 'design'],
      camera: 'Hasselblad Macro · Cinema Lab',
      location: 'Chennai Studio, IN',
      views: 1940,
      createdAt: new Date(now - 1000 * 60 * 320).toISOString(),
    },
    {
      id: 'ds-img-dunes',
      title: 'Twilight Sculptural Dunes',
      description: 'Razor-sharp wind-carved sand ridges glowing under rose-gold dusk and indigo shadow.',
      type: 'photo',
      mimeType: 'image/jpeg',
      storedName: 'seed_desert_dunes.jpg',
      originalName: 'twilight-sculptural-dunes.jpg',
      thumbName: 'seed_desert_dunes.jpg',
      width: 1408,
      height: 768,
      duration: 0,
      albumId: 'alb-travel',
      featured: false,
      featuredOrder: 99,
      favorite: true,
      tags: ['desert', 'dunes', 'minimal', 'twilight', 'landscape'],
      camera: 'Leica SL3 · 90mm APO',
      location: 'Sossusvlei, Namibia',
      views: 1420,
      createdAt: new Date(now - 1000 * 60 * 410).toISOString(),
    },
    {
      id: 'ds-img-aurora',
      title: 'Arctic Mirror — Still Plate',
      description: 'Long-exposure medium-format frame capturing emerald aurora symmetry on glassy alpine water.',
      type: 'photo',
      mimeType: 'image/jpeg',
      storedName: 'seed_aurora_fjord.jpg',
      originalName: 'arctic-mirror-still-plate.jpg',
      thumbName: 'seed_aurora_fjord.jpg',
      width: 1408,
      height: 768,
      duration: 0,
      albumId: 'alb-travel',
      featured: false,
      featuredOrder: 99,
      favorite: false,
      tags: ['aurora', 'reflection', 'night', 'still'],
      camera: 'Hasselblad X2D 100C',
      location: 'Tromsø, Norway',
      views: 1180,
      createdAt: new Date(now - 1000 * 60 * 520).toISOString(),
    },
    {
      id: 'ds-img-tokyo',
      title: 'Rain Boulevard — Midnight Still',
      description: 'Crisp architectural street study soaked in rain, bokeh lanterns, and deep cinema contrast.',
      type: 'photo',
      mimeType: 'image/jpeg',
      storedName: 'seed_tokyo_rain.jpg',
      originalName: 'rain-boulevard-midnight.jpg',
      thumbName: 'seed_tokyo_rain.jpg',
      width: 1408,
      height: 768,
      duration: 0,
      albumId: 'alb-neon',
      featured: false,
      featuredOrder: 99,
      favorite: true,
      tags: ['street', 'tokyo', 'bokeh', 'architecture'],
      camera: 'Sony A1 · 50mm f/1.2 GM',
      location: 'Shibuya, Tokyo',
      views: 1630,
      createdAt: new Date(now - 1000 * 60 * 640).toISOString(),
    },
    {
      id: 'ds-img-coast',
      title: 'Basalt Cathedral at Dusk',
      description: 'Molten gold ocean spray illuminating towering coastal cliffs during the final minute of sunset.',
      type: 'photo',
      mimeType: 'image/jpeg',
      storedName: 'seed_golden_coast.jpg',
      originalName: 'basalt-cathedral-dusk.jpg',
      thumbName: 'seed_golden_coast.jpg',
      width: 1408,
      height: 768,
      duration: 0,
      albumId: 'alb-travel',
      featured: false,
      featuredOrder: 99,
      favorite: false,
      tags: ['coast', 'sunset', 'dramatic', 'editorial'],
      camera: 'Fujifilm GFX 100 II',
      location: 'Vík, Iceland',
      views: 980,
      createdAt: new Date(now - 1000 * 60 * 780).toISOString(),
    },
    {
      id: 'ds-img-prism',
      title: 'Iridescent Obsidian Study #07',
      description: 'Sculptural dark glass splitting warm champagne light into crystalline caustic bands.',
      type: 'photo',
      mimeType: 'image/jpeg',
      storedName: 'seed_prism_studio.jpg',
      originalName: 'iridescent-obsidian-study-07.jpg',
      thumbName: 'seed_prism_studio.jpg',
      width: 1408,
      height: 768,
      duration: 0,
      albumId: 'alb-studio',
      featured: false,
      featuredOrder: 99,
      favorite: true,
      tags: ['glass', 'obsidian', 'gold', 'abstract'],
      camera: 'Phase One IQ4 150MP',
      location: 'Bala Creative Lab',
      views: 1290,
      createdAt: new Date(now - 1000 * 60 * 920).toISOString(),
    },
    {
      id: 'ds-img-cosmos',
      title: 'Celestial Veil — Deep Field',
      description: 'High-dynamic-range astrophotography study showcasing gold and ultraviolet cosmic clouds.',
      type: 'photo',
      mimeType: 'image/jpeg',
      storedName: 'seed_cosmos_nebula.jpg',
      originalName: 'celestial-veil-deep-field.jpg',
      thumbName: 'seed_cosmos_nebula.jpg',
      width: 1408,
      height: 768,
      duration: 0,
      albumId: 'alb-cinema',
      featured: false,
      featuredOrder: 99,
      favorite: false,
      tags: ['cosmos', 'astro', 'hdr', 'gold'],
      camera: 'Takahashi FSQ-106EDX4',
      location: 'Atacama Observatory',
      views: 2040,
      createdAt: new Date(now - 1000 * 60 * 1100).toISOString(),
    },
  ];

  return defs
    .filter((d) => fs.existsSync(path.join(mediaDir, d.storedName)))
    .map((d) => ({
      ...d,
      size: fileSizeOr(path.join(mediaDir, d.storedName), 0),
      localAvailable: true,
      thumbAvailable: fs.existsSync(path.join(thumbsDir, d.thumbName)),
      trashedAt: null,
      uploadedBy: 'admin@balasoftware.com',
      cloud: {
        provider: 'local',
        status: 'local', // local | syncing | synced | error
        key: null,
        url: null,
        error: null,
        syncedAt: null,
      },
    }));
}

export function createStore(dataDir) {
  const mediaDir = path.join(dataDir, 'media');
  const thumbsDir = path.join(dataDir, 'thumbs');
  const chunksDir = path.join(dataDir, 'chunks');
  const storePath = path.join(dataDir, 'store.json');

  fs.mkdirSync(mediaDir, { recursive: true });
  fs.mkdirSync(thumbsDir, { recursive: true });
  fs.mkdirSync(chunksDir, { recursive: true });

  let state;

  function makeInitialState() {
    const now = new Date().toISOString();
    return {
      version: 1,
      settings: {
        brandName: 'DriveSelf',
        tagline: 'Cinema Photo & Video Cloud',
        company: 'Bala Software',
        domain: 'https://balasoftware.com/driveself',
        accent: 'gold', // gold | violet | cyan | rose | emerald
        theme: 'obsidian', // obsidian | midnight | velvet | pearl
        animationLevel: 'ultra', // ultra | balanced | reduced
        autoPlayOnScroll: true,
        heroAutoAdvanceSec: 9,
        heroMutedDefault: true,
        showParticles: true,
        showSpotlight: true,
        showPreloader: true,
        defaultView: 'feed', // feed | bento | drive
        language: 'en', // en | ta
        requireLogin: false,
        storageQuotaBytes: 100 * 1024 * 1024 * 1024, // 100 GB display quota
      },
      storage: defaultStorageConfig(),
      albums: [
        {
          id: 'alb-cinema',
          name: 'Cinema Reels',
          description: 'Flagship looping HDR showreels & master video plates',
          color: '#e8c167',
          icon: 'film',
          createdAt: now,
        },
        {
          id: 'alb-travel',
          name: 'Travel & Horizons',
          description: 'Aerial landscapes, ocean cliffs, dunes, and polar skies',
          color: '#38bdf8',
          icon: 'compass',
          createdAt: now,
        },
        {
          id: 'alb-neon',
          name: 'Midnight Neon',
          description: 'Rain-soaked cityscapes and nocturnal street cinema',
          color: '#c084fc',
          icon: 'sparkles',
          createdAt: now,
        },
        {
          id: 'alb-studio',
          name: 'Abstract Studio',
          description: 'Macro glass caustics, deep space, and design plates',
          color: '#f472b6',
          icon: 'aperture',
          createdAt: now,
        },
      ],
      media: buildSeedMedia(mediaDir, thumbsDir),
      users: [
        {
          id: 'usr-admin',
          name: 'Bala Admin',
          email: 'admin@balasoftware.com',
          role: 'admin',
          passwordHash: hashPassword('admin1234'),
          createdAt: now,
        },
      ],
      apiKeys: [],
      audit: [
        {
          id: crypto.randomUUID(),
          action: 'system.init',
          detail: 'DriveSelf initialized with curated HD showcase reels & AES-256-GCM storage vault',
          actor: 'system',
          at: now,
        },
      ],
    };
  }

  if (fs.existsSync(storePath)) {
    try {
      state = JSON.parse(fs.readFileSync(storePath, 'utf8'));
      if (!state.storage) state.storage = defaultStorageConfig();
      if (!state.apiKeys) state.apiKeys = [];
      if (!state.audit) state.audit = [];
      if (!state.albums) state.albums = [];
      if (!state.media) state.media = [];
      if (!state.users || state.users.length === 0) {
        state.users = makeInitialState().users;
      }
      // Refresh sizes if needed
      for (const m of state.media) {
        if (m.localAvailable && m.storedName) {
          const p = path.join(mediaDir, m.storedName);
          if (fs.existsSync(p)) {
            m.size = fs.statSync(p).size;
          }
        }
      }
    } catch {
      state = makeInitialState();
    }
  } else {
    state = makeInitialState();
  }

  function save() {
    const tmp = `${storePath}.tmp.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
    fs.renameSync(tmp, storePath);
  }

  function addAudit(action, detail, actor = 'admin') {
    state.audit.unshift({
      id: crypto.randomUUID(),
      action,
      detail,
      actor,
      at: new Date().toISOString(),
    });
    if (state.audit.length > 200) state.audit.length = 200;
  }

  save();

  return {
    dataDir,
    mediaDir,
    thumbsDir,
    chunksDir,
    getState: () => state,
    save,
    addAudit,
  };
}
