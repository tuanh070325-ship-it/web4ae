import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

export interface WardItem {
  code: string;
  name: string;
}

export interface DistrictItem {
  code: string;
  name: string;
  wards: WardItem[];
}

export interface ProvinceItem {
  code: string;
  name: string;
  has_districts: boolean;
  districts?: DistrictItem[];
  wards?: WardItem[];
}

export interface ResolvedAddress {
  province_code: string;
  province_name: string;
  district_code: string | null;
  district_name: string | null;
  ward_code: string;
  ward_name: string;
}

@Injectable()
export class LocationsService implements OnModuleInit {
  private readonly logger = new Logger(LocationsService.name);
  private data: ProvinceItem[] = [];

  onModuleInit() {
    this.loadDataset();
  }

  loadDataset(): void {
    const currentDir = path.dirname(fileURLToPath(import.meta.url));
    const potentialPaths = [
      path.resolve(currentDir, 'data', 'locations.json'),
      path.resolve(process.cwd(), 'src', 'locations', 'data', 'locations.json'),
      path.resolve(process.cwd(), 'shopanime_be', 'src', 'locations', 'data', 'locations.json'),
    ];

    let loaded = false;
    for (const p of potentialPaths) {
      if (fs.existsSync(p)) {
        try {
          const raw = fs.readFileSync(p, 'utf8');
          this.data = JSON.parse(raw);
          this.logger.log(`Loaded ${this.data.length} provinces/cities from ${p}`);
          loaded = true;
          break;
        } catch (err) {
          this.logger.error(`Failed to parse location dataset from ${p}:`, err);
        }
      }
    }

    if (!loaded) {
      this.logger.warn(
        'Official administrative locations dataset not found at src/locations/data/locations.json. Awaiting user-provided dataset file.',
      );
    }
  }

  isLoaded(): boolean {
    return this.data.length > 0;
  }

  getProvinces(): { code: string; name: string; has_districts: boolean }[] {
    return this.data.map((p) => ({
      code: p.code,
      name: p.name,
      has_districts: Boolean(p.has_districts),
    }));
  }

  getDistricts(provinceCode: string): { code: string; name: string }[] {
    const normalized = String(provinceCode).trim().padStart(2, '0');
    const province = this.data.find(
      (p) => String(p.code) === String(provinceCode).trim() || String(p.code) === normalized,
    );
    if (!province || !province.has_districts || !province.districts) {
      return [];
    }
    return province.districts.map((d) => ({
      code: d.code,
      name: d.name,
    }));
  }

  getWards(provinceCode: string, districtCode?: string): WardItem[] {
    const normalized = String(provinceCode).trim().padStart(2, '0');
    const province = this.data.find(
      (p) => String(p.code) === String(provinceCode).trim() || String(p.code) === normalized,
    );
    if (!province) {
      return [];
    }

    // 2-level structure: province directly has wards
    if (!province.has_districts && province.wards) {
      return province.wards;
    }

    // 3-level structure: district has wards
    if (districtCode && province.districts) {
      const district = province.districts.find((d) => String(d.code) === String(districtCode));
      return district?.wards || [];
    }

    return [];
  }

  resolveAddress(provinceCode: string, districtCode: string | null, wardCode: string): ResolvedAddress | null {
    const trimmedProvince = provinceCode.trim();
    const normalizedProvince = trimmedProvince.padStart(2, '0');
    const province = this.data.find((item) => item.code === trimmedProvince || item.code === normalizedProvince);
    if (!province) {
      return null;
    }

    const trimmedWard = wardCode.trim();
    const normalizedWard = trimmedWard.padStart(5, '0');

    if (province.has_districts) {
      if (!districtCode) {
        return null;
      }
      const trimmedDistrict = districtCode.trim();
      const district = province.districts?.find((item) => item.code === trimmedDistrict);
      const ward = district?.wards.find((item) => item.code === trimmedWard || item.code === normalizedWard);
      if (!district || !ward) {
        return null;
      }
      return {
        province_code: province.code,
        province_name: province.name,
        district_code: district.code,
        district_name: district.name,
        ward_code: ward.code,
        ward_name: ward.name,
      };
    }

    if (districtCode && districtCode.trim()) {
      return null;
    }
    const ward = province.wards?.find((item) => item.code === trimmedWard || item.code === normalizedWard);
    if (!ward) {
      return null;
    }
    return {
      province_code: province.code,
      province_name: province.name,
      district_code: null,
      district_name: null,
      ward_code: ward.code,
      ward_name: ward.name,
    };
  }
}