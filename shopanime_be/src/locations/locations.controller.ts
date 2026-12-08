import { Controller, Get, Inject, Query } from '@nestjs/common';
import { LocationsService } from './locations.service.js';

@Controller('locations')
export class LocationsController {
  constructor(@Inject(LocationsService) private readonly locationsService: LocationsService) {}

  @Get('provinces')
  getProvinces() {
    return {
      success: true,
      data: this.locationsService.getProvinces(),
      loaded: this.locationsService.isLoaded(),
    };
  }

  @Get('districts')
  getDistricts(@Query('province_code') provinceCode?: string) {
    if (!provinceCode) {
      return { success: true, data: [] };
    }
    return {
      success: true,
      data: this.locationsService.getDistricts(provinceCode),
    };
  }

  @Get('wards')
  getWards(
    @Query('province_code') provinceCode?: string,
    @Query('district_code') districtCode?: string,
  ) {
    if (!provinceCode) {
      return { success: true, data: [] };
    }
    return {
      success: true,
      data: this.locationsService.getWards(provinceCode, districtCode),
    };
  }
}