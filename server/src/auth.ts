import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { getCityInfo, normalizeCity } from './config.js';
import { normalizeAllergens } from './guardrails.js';
import { SessionModel, UserModel, type IUser } from './models.js';
import { AppError, type Diet, type UserProfile } from './types.js';

const TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export function hashPassword(password: string, existingSalt?: string): { hash: string; salt: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { hash: derived, salt };
}

export function verifyPassword(password: string, expectedHash: string, salt: string): boolean {
  const { hash } = hashPassword(password, salt);
  const a = Buffer.from(hash, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function mapUserDoc(doc: IUser): UserProfile {
  return {
    id: doc.id,
    name: doc.name,
    email: doc.email,
    address: doc.address,
    city: doc.city,
    lat: doc.lat,
    lng: doc.lng,
    diet: doc.diet,
    allergens: normalizeAllergens(doc.allergens || []),
    default_budget: doc.defaultBudget,
    is_eval: Boolean(doc.isEval),
    created_at: doc.createdAt instanceof Date ? doc.createdAt.toISOString() : String(doc.createdAt),
  };
}

export async function issueSessionToken(userId: string): Promise<string> {
  const token = `twg_${crypto.randomBytes(24).toString('base64url')}`;
  const tokenHash = hashToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + TOKEN_TTL_MS);
  await SessionModel.create({
    tokenHash,
    userId,
    createdAt: now,
    expiresAt,
  });
  return token;
}

export async function revokeSessionToken(token: string): Promise<void> {
  await SessionModel.deleteOne({ tokenHash: hashToken(token) });
}

export async function getUserByToken(token: string): Promise<UserProfile | null> {
  if (!token) return null;
  const session = await SessionModel.findOne({
    tokenHash: hashToken(token),
    expiresAt: { $gt: new Date() },
  }).lean();
  if (!session) return null;
  const user = await UserModel.findOne({ id: session.userId }).lean();
  return user ? mapUserDoc(user) : null;
}

export async function getUserById(userId: string): Promise<UserProfile | null> {
  const user = await UserModel.findOne({ id: userId }).lean();
  return user ? mapUserDoc(user) : null;
}

export async function createUser(input: {
  name: string;
  email: string;
  password: string;
  address?: string;
  city?: string;
  diet?: Diet;
  allergens?: string[];
  default_budget?: number;
  is_eval?: boolean;
}): Promise<{ user: UserProfile; token: string }> {
  const email = input.email.trim().toLowerCase();
  const existing = await UserModel.exists({ email });
  if (existing) {
    throw new AppError('EMAIL_EXISTS', 'An account with this email already exists.', 409);
  }

  const city = normalizeCity(input.city);
  const cityInfo = getCityInfo(city);
  const address = input.address?.trim() || cityInfo.defaultAddress;
  const id = `usr_${crypto.randomBytes(10).toString('base64url')}`;
  const { hash, salt } = hashPassword(input.password);
  const allergens = normalizeAllergens(input.allergens || []);
  const createdAt = new Date();
  const budget = input.default_budget && input.default_budget > 0 ? input.default_budget : 500;

  const created = await UserModel.create({
    id,
    name: input.name.trim(),
    email,
    passwordHash: hash,
    passwordSalt: salt,
    address,
    city,
    lat: cityInfo.lat,
    lng: cityInfo.lng,
    diet: input.diet || 'veg',
    allergens,
    defaultBudget: budget,
    isEval: Boolean(input.is_eval),
    createdAt,
  });

  const user = mapUserDoc(created);
  const token = await issueSessionToken(id);
  return { user, token };
}

export async function loginUser(emailRaw: string, password: string): Promise<{ user: UserProfile; token: string }> {
  const email = emailRaw.trim().toLowerCase();
  const doc = await UserModel.findOne({ email }).lean();
  if (!doc || !verifyPassword(password, doc.passwordHash, doc.passwordSalt)) {
    throw new AppError('INVALID_CREDENTIALS', 'Invalid email or password.', 401);
  }
  const user = mapUserDoc(doc);
  const token = await issueSessionToken(user.id);
  return { user, token };
}

export async function updateUserProfile(
  userId: string,
  updates: {
    name?: string;
    address?: string;
    city?: string;
    lat?: number;
    lng?: number;
    diet?: Diet;
    allergens?: string[];
    default_budget?: number;
  }
): Promise<UserProfile> {
  const current = await getUserById(userId);
  if (!current) {
    throw new AppError('USER_NOT_FOUND', 'User not found.', 404);
  }

  const nextCity = updates.city ? normalizeCity(updates.city) : current.city;
  const cityChanged = nextCity !== current.city;
  const cityInfo = getCityInfo(nextCity);

  const updated = await UserModel.findOneAndUpdate(
    { id: userId },
    {
      $set: {
        name: updates.name?.trim() || current.name,
        address: updates.address?.trim() || (cityChanged ? cityInfo.defaultAddress : current.address),
        city: nextCity,
        lat: updates.lat ?? (cityChanged ? cityInfo.lat : current.lat),
        lng: updates.lng ?? (cityChanged ? cityInfo.lng : current.lng),
        diet: updates.diet || current.diet,
        allergens: updates.allergens !== undefined ? normalizeAllergens(updates.allergens) : current.allergens,
        defaultBudget: updates.default_budget ?? current.default_budget,
      },
    },
    { new: true }
  ).lean();

  if (!updated) throw new AppError('USER_NOT_FOUND', 'User not found.', 404);
  return mapUserDoc(updated);
}

export async function createEvalUserWithToken(profile: {
  diet: Diet;
  allergens: string[];
  city: string;
  budget: number;
  address?: string;
  name?: string;
}): Promise<{ user: UserProfile; token: string }> {
  const rand = crypto.randomBytes(6).toString('hex');
  return createUser({
    name: profile.name || `Eval User (${profile.diet}, ${normalizeCity(profile.city)})`,
    email: `eval-${rand}@twiggy.local`,
    password: crypto.randomBytes(16).toString('hex'),
    address: profile.address,
    city: profile.city,
    diet: profile.diet,
    allergens: profile.allergens,
    default_budget: profile.budget,
    is_eval: true,
  });
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (header && header.toLowerCase().startsWith('bearer ')) {
    const token = header.slice(7).trim();
    if (token) return token;
  }
  const queryToken = req.query.token;
  if (typeof queryToken === 'string' && queryToken.trim()) {
    return queryToken.trim();
  }
  return null;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: UserProfile;
      bearerToken?: string;
    }
  }
}

export async function requireAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Missing Authorization: Bearer <token> header.' } });
      return;
    }
    const user = await getUserByToken(token);
    if (!user) {
      res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'Bearer token is invalid or expired.' } });
      return;
    }
    req.user = user;
    req.bearerToken = token;
    next();
  } catch (err) {
    next(err);
  }
}
