import mongoose from 'mongoose';
import { CONFIG, normalizeMongoUri } from './config.js';

let activeUri: string | null = null;
let overrideTestUri: string | null = null;

export function setMongoUriForTest(uri: string): void {
  overrideTestUri = normalizeMongoUri(uri);
}

export function clearMongoUriOverride(): void {
  overrideTestUri = null;
}

export function getActiveMongoUri(): string {
  return normalizeMongoUri(overrideTestUri || CONFIG.mongodbUri);
}

export async function connectDb(customUri?: string): Promise<typeof mongoose> {
  const targetUri = normalizeMongoUri(customUri || overrideTestUri || CONFIG.mongodbUri);

  if (mongoose.connection.readyState === 1 && activeUri === targetUri) {
    return mongoose;
  }

  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }

  const conn = await mongoose.connect(targetUri);
  activeUri = targetUri;
  return conn;
}

export async function disconnectDb(): Promise<void> {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
  activeUri = null;
}

export async function dropCurrentDatabase(): Promise<void> {
  if (mongoose.connection.readyState === 1 && mongoose.connection.db) {
    await mongoose.connection.db.dropDatabase();
  }
}

export function buildIsolatedTestMongoUri(prefix = 'twiggy_test'): string {
  const baseUri = normalizeMongoUri(CONFIG.mongodbUri);
  const queryIdx = baseUri.indexOf('?');
  const base = queryIdx === -1 ? baseUri : baseUri.slice(0, queryIdx);
  const query = queryIdx === -1 ? '' : baseUri.slice(queryIdx);
  const schemeEnd = base.indexOf('://');
  const afterScheme = base.slice(schemeEnd + 3);
  const slashIdx = afterScheme.indexOf('/');
  const hostPart = slashIdx === -1 ? base : base.slice(0, schemeEnd + 3 + slashIdx);
  const uniqueName = `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return `${hostPart}/${uniqueName}${query}`;
}
