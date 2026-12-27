import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
function findRootDir(startDir: string): string {
  let dir = startDir;
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return path.resolve(startDir, '../..');
}
export const ROOT_DIR = findRootDir(__dirname);

export const DEFAULT_DB_NAME = 'twiggy_genie';

/**
 * Ensures a MongoDB URI always includes a database name.
 * e.g. "mongodb://localhost:27017/" -> "mongodb://localhost:27017/twiggy_genie"
 *      "mongodb://localhost:27017"  -> "mongodb://localhost:27017/twiggy_genie"
 *      "mongodb+srv://host/?retryWrites=true" -> "mongodb+srv://host/twiggy_genie?retryWrites=true"
 */
export function normalizeMongoUri(raw?: string, defaultDbName = DEFAULT_DB_NAME): string {
  const input = (raw || '').trim() || `mongodb://localhost:27017/${defaultDbName}`;
  const queryIdx = input.indexOf('?');
  const base = queryIdx === -1 ? input : input.slice(0, queryIdx);
  const query = queryIdx === -1 ? '' : input.slice(queryIdx);

  const schemeEnd = base.indexOf('://');
  if (schemeEnd === -1) return input;
  const afterScheme = base.slice(schemeEnd + 3);
  const slashIdx = afterScheme.indexOf('/');

  if (slashIdx === -1) {
    return `${base}/${defaultDbName}${query}`;
  }
  const dbPart = afterScheme.slice(slashIdx + 1).trim();
  if (!dbPart) {
    return `${base.replace(/\/+$/, '')}/${defaultDbName}${query}`;
  }
  return input;
}

export const CONFIG = {
  port: Number(process.env.PORT || 3001),
  mongodbUri: normalizeMongoUri(process.env.MONGODB_URI, DEFAULT_DB_NAME),
  dataDir: path.resolve(ROOT_DIR, 'data'),
  webDistDir: path.resolve(ROOT_DIR, 'dist/web'),
  corsOrigin: process.env.CORS_ORIGIN || '*',
  publicBaseUrl: process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3001}`,
  simulatorStepMs: Number(process.env.SIMULATOR_STEP_MS || 6000),
  confirmationTtlMs: 10 * 60 * 1000, // 10 minutes
  highValueThreshold: 2000, // ₹2,000 guardrail
  deliveryFeeFlat: 29,
  freeDeliveryThreshold: 499,
  platformFee: 5,
  gstRate: 0.05,
  llm: {
    geminiApiKey: process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '',
    geminiModel: process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
    groqApiKey: process.env.GROQ_API_KEY || '',
    groqModel: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
    openrouterApiKey: process.env.OPENROUTER_API_KEY || '',
    openrouterModel: process.env.OPENROUTER_MODEL || 'google/gemini-2.0-flash-001',
    openaiApiKey: process.env.OPENAI_API_KEY || '',
    openaiModel: process.env.OPENAI_MODEL || 'gpt-4o-mini',
  },
};

export interface CityInfo {
  name: string;
  lat: number;
  lng: number;
  defaultAddress: string;
  weather: {
    condition: string;
    tempC: number;
    emoji: string;
    vibe: string;
    suggestedCuisines: string[];
  };
}

export const CITIES: Record<string, CityInfo> = {
  Bengaluru: {
    name: 'Bengaluru',
    lat: 12.9716,
    lng: 77.5946,
    defaultAddress: '100 Feet Road, Indiranagar, Bengaluru',
    weather: {
      condition: 'Breezy & Pleasant',
      tempC: 23,
      emoji: '🌤️',
      vibe: 'Crisp Bengaluru evening — hot dosas, fiery biryani, or comforting South Indian fare.',
      suggestedCuisines: ['South Indian', 'Biryani', 'Street Food'],
    },
  },
  Mumbai: {
    name: 'Mumbai',
    lat: 19.076,
    lng: 72.8777,
    defaultAddress: 'Pali Hill, Bandra West, Mumbai',
    weather: {
      condition: 'Warm & Humid',
      tempC: 30,
      emoji: '🌦️',
      vibe: 'Passing coastal drizzle — crispy street food, pav bhaji, or light salads hit right.',
      suggestedCuisines: ['Street Food', 'Healthy', 'North Indian'],
    },
  },
  Delhi: {
    name: 'Delhi',
    lat: 28.6139,
    lng: 77.209,
    defaultAddress: 'Connaught Place, New Delhi',
    weather: {
      condition: 'Cool Evening',
      tempC: 19,
      emoji: '🌫️',
      vibe: 'Cool Delhi air — rich North Indian curries, warm dal makhani, or spicy Chinese.',
      suggestedCuisines: ['North Indian', 'Chinese', 'Street Food'],
    },
  },
  Hyderabad: {
    name: 'Hyderabad',
    lat: 17.385,
    lng: 78.4867,
    defaultAddress: 'Jubilee Hills, Hyderabad',
    weather: {
      condition: 'Clear & Warm',
      tempC: 29,
      emoji: '☀️',
      vibe: 'Classic Hyderabad heat — Hyderabadi biryani, South Indian spice, or cool desserts.',
      suggestedCuisines: ['Biryani', 'South Indian', 'Desserts'],
    },
  },
  Chennai: {
    name: 'Chennai',
    lat: 13.0827,
    lng: 80.2707,
    defaultAddress: 'Nungambakkam, Chennai',
    weather: {
      condition: 'Coastal Breeze',
      tempC: 31,
      emoji: '🌊',
      vibe: 'Warm coastal night — Chettinad spice, fresh seafood, or classic dosa & idli.',
      suggestedCuisines: ['South Indian', 'Seafood', 'Biryani'],
    },
  },
  Pune: {
    name: 'Pune',
    lat: 18.5204,
    lng: 73.8567,
    defaultAddress: 'Koregaon Park, Pune',
    weather: {
      condition: 'Pleasant & Mild',
      tempC: 24,
      emoji: '⛅',
      vibe: 'Perfect Pune weather — street food classics, healthy bowls, or indulgent desserts.',
      suggestedCuisines: ['Street Food', 'Healthy', 'North Indian'],
    },
  },
};

export function normalizeCity(city?: string | null): string {
  if (!city) return 'Bengaluru';
  const trimmed = city.trim().toLowerCase();
  const alias: Record<string, string> = {
    bangalore: 'Bengaluru',
    bengaluru: 'Bengaluru',
    blr: 'Bengaluru',
    mumbai: 'Mumbai',
    bombay: 'Mumbai',
    delhi: 'Delhi',
    'new delhi': 'Delhi',
    ncr: 'Delhi',
    hyderabad: 'Hyderabad',
    hyd: 'Hyderabad',
    chennai: 'Chennai',
    madras: 'Chennai',
    pune: 'Pune',
  };
  return alias[trimmed] || Object.keys(CITIES).find((c) => c.toLowerCase() === trimmed) || 'Bengaluru';
}

export function getCityInfo(city?: string | null): CityInfo {
  return CITIES[normalizeCity(city)] || CITIES.Bengaluru;
}

export function getActiveLlmProvider(): {
  provider: 'gemini' | 'groq' | 'openrouter' | 'openai' | 'deterministic';
  model: string;
} {
  if (CONFIG.llm.geminiApiKey) return { provider: 'gemini', model: CONFIG.llm.geminiModel };
  if (CONFIG.llm.groqApiKey) return { provider: 'groq', model: CONFIG.llm.groqModel };
  if (CONFIG.llm.openrouterApiKey) return { provider: 'openrouter', model: CONFIG.llm.openrouterModel };
  if (CONFIG.llm.openaiApiKey) return { provider: 'openai', model: CONFIG.llm.openaiModel };
  return { provider: 'deterministic', model: 'twiggy-mcp-planner-v1' };
}
