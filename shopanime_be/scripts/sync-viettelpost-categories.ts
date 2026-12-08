import 'dotenv/config';
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

interface ViettelPostProvince {
  PROVINCE_ID: number;
  PROVINCE_CODE: string | number;
  PROVINCE_NAME: string;
}

interface GsoProvince {
  code: string;
  name: string;
}

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const outputDir = path.resolve(currentDir, '..', 'src', 'shipping', 'data');
const outputPath = path.resolve(outputDir, 'viettelpost-gso-mapping.json');
const locationsPath = path.resolve(currentDir, '..', 'src', 'locations', 'data', 'locations.json');

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function normalizeName(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/^(tinh|thanh pho)\s+/i, '')
    .replace(/[^a-z0-9]/g, '');
}

async function syncCategories(): Promise<void> {
  const token = process.env.VIETTELPOST_TOKEN;
  if (!token || token === 'placeholder-token') {
    throw new Error('VIETTELPOST_TOKEN is required; no guessed provider IDs will be written.');
  }
  if (!fs.existsSync(locationsPath)) {
    throw new Error(`Administrative location dataset not found: ${locationsPath}`);
  }

  const locations = JSON.parse(fs.readFileSync(locationsPath, 'utf8')) as unknown;
  if (!Array.isArray(locations) || locations.length !== 34) {
    throw new Error('The local dataset must contain the verified 34 current provinces before mapping ViettelPost.');
  }
  const provinces = locations as GsoProvince[];
  const apiBase = process.env.VIETTELPOST_API_BASE || 'https://partner.viettelpost.vn/v2';
  const response = await fetch(`${apiBase}/categories/listProvince`, {
    headers: { Token: token },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) {
    throw new Error(`ViettelPost returned HTTP ${response.status} while listing provinces.`);
  }

  const json: unknown = await response.json();
  const liveValues = isRecord(json) && Array.isArray(json.data) ? json.data : null;
  if (!liveValues || liveValues.length !== 34) {
    throw new Error('ViettelPost province catalog does not match the 34-province location dataset.');
  }

  const liveProvinces: ViettelPostProvince[] = liveValues.filter(
    (value): value is ViettelPostProvince =>
      isRecord(value) &&
      Number.isSafeInteger(value.PROVINCE_ID) &&
      typeof value.PROVINCE_NAME === 'string' &&
      (typeof value.PROVINCE_CODE === 'string' || typeof value.PROVINCE_CODE === 'number'),
  );
  if (liveProvinces.length !== 34) {
    throw new Error('ViettelPost returned incomplete province records.');
  }

  const mapping = provinces.map((province) => {
    const matched = liveProvinces.find(
      (candidate) =>
        String(candidate.PROVINCE_CODE).padStart(2, '0') === province.code ||
        normalizeName(candidate.PROVINCE_NAME) === normalizeName(province.name),
    );
    if (!matched) {
      throw new Error(`No ViettelPost province match for ${province.code} (${province.name}).`);
    }
    return {
      viettel_province_id: matched.PROVINCE_ID,
      gso_province_code: province.code,
      province_name: province.name,
    };
  });

  if (new Set(mapping.map((item) => item.viettel_province_id)).size !== mapping.length) {
    throw new Error('ViettelPost mapping contains duplicate provider IDs.');
  }

  const rawMapping = JSON.stringify(mapping);
  const output = {
    version: '1.0.0',
    generated_at: new Date().toISOString(),
    source: 'live_viettelpost_api',
    total_provinces: mapping.length,
    checksum: crypto.createHash('sha256').update(rawMapping).digest('hex'),
    provinces: mapping,
  };

  fs.mkdirSync(outputDir, { recursive: true });
  fs.writeFileSync(outputPath, JSON.stringify(output, null, 2), 'utf8');
  console.log(`Generated verified ViettelPost province mapping at ${outputPath}`);
}

syncCategories().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
