import { useEffect, useState } from 'react';
import { apiGet } from '../../lib/api';
import type { ApiResponse, DistrictOption, ProvinceOption, SelectedLocation, WardOption } from '../../lib/types';

interface LocationSelectorProps {
  value: Partial<SelectedLocation>;
  onChange: (location: SelectedLocation) => void;
  disabled?: boolean;
}

export function LocationSelector({ value, onChange, disabled }: LocationSelectorProps) {
  const [provinces, setProvinces] = useState<ProvinceOption[]>([]);
  const [districts, setDistricts] = useState<DistrictOption[]>([]);
  const [wards, setWards] = useState<WardOption[]>([]);
  const [isDatasetLoaded, setIsDatasetLoaded] = useState<boolean>(false);
  const [loading, setLoading] = useState<boolean>(true);

  // Fetch provinces on mount
  useEffect(() => {
    let active = true;
    apiGet<ApiResponse<ProvinceOption[]> & { loaded?: boolean }>('/locations/provinces')
      .then((res) => {
        if (!active) {
          return;
        }
        setProvinces(res.data || []);
        setIsDatasetLoaded(Boolean(res.loaded && res.data?.length > 0));
      })
      .catch((err) => {
        console.error('Failed to load provinces:', err);
      })
      .finally(() => {
        if (active) {
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  // Fetch districts when province changes
  useEffect(() => {
    if (!value.province_code) {
      setDistricts([]);
      setWards([]);
      return;
    }

    const currentProvince = provinces.find((p) => p.code === value.province_code);
    if (!currentProvince) {
      return;
    }

    let active = true;
    if (currentProvince.has_districts) {
      apiGet<ApiResponse<DistrictOption[]>>(`/locations/districts?province_code=${value.province_code}`)
        .then((res) => {
          if (active) {
            setDistricts(res.data || []);
          }
        })
        .catch(console.error);
    } else {
      setDistricts([]);
      // Load wards directly for 2-level province
      apiGet<ApiResponse<WardOption[]>>(`/locations/wards?province_code=${value.province_code}`)
        .then((res) => {
          if (active) {
            setWards(res.data || []);
          }
        })
        .catch(console.error);
    }

    return () => {
      active = false;
    };
  }, [value.province_code, provinces]);

  // Fetch wards when district changes (for 3-level provinces)
  useEffect(() => {
    const currentProvince = provinces.find((p) => p.code === value.province_code);
    if (!currentProvince?.has_districts || !value.district_code) {
      return;
    }

    let active = true;
    apiGet<ApiResponse<WardOption[]>>(
      `/locations/wards?province_code=${value.province_code}&district_code=${value.district_code}`,
    )
      .then((res) => {
        if (active) {
          setWards(res.data || []);
        }
      })
      .catch(console.error);

    return () => {
      active = false;
    };
  }, [value.province_code, value.district_code, provinces]);

  const handleProvinceSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedCode = e.target.value;
    const selected = provinces.find((p) => p.code === selectedCode);
    if (!selected) {
      onChange({
        province_code: '',
        province_name: '',
        district_code: '',
        district_name: '',
        ward_code: '',
        ward_name: '',
      });
      return;
    }

    onChange({
      province_code: selected.code,
      province_name: selected.name,
      district_code: '',
      district_name: '',
      ward_code: '',
      ward_name: '',
    });
  };

  const handleDistrictSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedCode = e.target.value;
    const selected = districts.find((d) => d.code === selectedCode);
    onChange({
      province_code: value.province_code || '',
      province_name: value.province_name || '',
      district_code: selected?.code || '',
      district_name: selected?.name || '',
      ward_code: '',
      ward_name: '',
    });
  };

  const handleWardSelect = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const selectedCode = e.target.value;
    const selected = wards.find((w) => w.code === selectedCode);
    onChange({
      province_code: value.province_code || '',
      province_name: value.province_name || '',
      district_code: value.district_code || '',
      district_name: value.district_name || '',
      ward_code: selected?.code || '',
      ward_name: selected?.name || '',
    });
  };

  const currentProvince = provinces.find((p) => p.code === value.province_code);
  const showDistrictSelect = currentProvince?.has_districts !== false;

  // Fallback to manual text inputs if dataset is not yet provided by the user
  if (!loading && !isDatasetLoaded) {
    return (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <input
          value={value.ward_name || ''}
          onChange={(e) =>
            onChange({
              province_code: value.province_code || '',
              province_name: value.province_name || '',
              district_code: value.district_code || '',
              district_name: value.district_name || '',
              ward_code: '',
              ward_name: e.target.value,
            })
          }
          type="text"
          placeholder="Phường / Xã (Ward)"
          className="w-full bg-[#24262f] border border-[#2e333d] rounded-md px-4 py-3 text-white focus:outline-none placeholder-[#5e6677] transition-all text-sm"
          disabled={disabled}
        />
        <input
          value={value.district_name || ''}
          onChange={(e) =>
            onChange({
              province_code: value.province_code || '',
              province_name: value.province_name || '',
              district_code: '',
              district_name: e.target.value,
              ward_code: value.ward_code || '',
              ward_name: value.ward_name || '',
            })
          }
          type="text"
          placeholder="Quận / Huyện (District)"
          className="w-full bg-[#24262f] border border-[#2e333d] rounded-md px-4 py-3 text-white focus:outline-none placeholder-[#5e6677] transition-all text-sm"
          disabled={disabled}
        />
        <input
          required
          value={value.province_name || ''}
          onChange={(e) =>
            onChange({
              province_code: '',
              province_name: e.target.value,
              district_code: value.district_code || '',
              district_name: value.district_name || '',
              ward_code: value.ward_code || '',
              ward_name: value.ward_name || '',
            })
          }
          type="text"
          placeholder="Tỉnh / Thành phố (City/Province)"
          className="w-full bg-[#24262f] border border-red-500/60 rounded-md px-4 py-3 text-white focus:outline-none placeholder-[#5e6677] transition-all text-sm"
          disabled={disabled}
        />
      </div>
    );
  }

  return (
    <div className={`grid grid-cols-1 ${showDistrictSelect ? 'md:grid-cols-3' : 'md:grid-cols-2'} gap-4`}>
      {/* Province Select */}
      <div>
        <select
          required
          value={value.province_code || ''}
          onChange={handleProvinceSelect}
          disabled={disabled || loading}
          className="w-full bg-[#24262f] border border-red-500/60 rounded-md px-4 py-3 text-white focus:outline-none transition-all text-sm"
        >
          <option value="">-- Chọn Tỉnh / Thành phố --</option>
          {provinces.map((p) => (
            <option key={p.code} value={p.code}>
              {p.name}
            </option>
          ))}
        </select>
      </div>

      {/* District Select (only shown for 3-tier provinces) */}
      {showDistrictSelect && (
        <div>
          <select
            value={value.district_code || ''}
            onChange={handleDistrictSelect}
            disabled={disabled || !value.province_code || districts.length === 0}
            className="w-full bg-[#24262f] border border-[#2e333d] rounded-md px-4 py-3 text-white focus:outline-none transition-all text-sm disabled:opacity-50"
          >
            <option value="">-- Chọn Quận / Huyện --</option>
            {districts.map((d) => (
              <option key={d.code} value={d.code}>
                {d.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {/* Ward Select */}
      <div>
        <select
          required
          value={value.ward_code || ''}
          onChange={handleWardSelect}
          disabled={disabled || !value.province_code || wards.length === 0}
          className="w-full bg-[#24262f] border border-[#2e333d] rounded-md px-4 py-3 text-white focus:outline-none transition-all text-sm disabled:opacity-50"
        >
          <option value="">-- Chọn Phường / Xã --</option>
          {wards.map((w) => (
            <option key={w.code} value={w.code}>
              {w.name}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}