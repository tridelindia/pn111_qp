import { HttpClient } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { SensorModel } from '../../models/station.model';
import { environment } from '../../../environments/environment';

export interface StationConfigs {
  id: number;
  station_id: string;
  station_name: string;
  warning: string;
  danger: string;
  geo_format: string;
  lat_dd: number;
  lat_deg: number;
  lat_min: number;
  lat_sec: number;
  lon_dd: number;
  lon_deg: number;
  lon_min: number;
  lon_sec: number;
  sensors: [];
  created_at: string;
  status: string;
}

export interface HomeConfig {
  id?: number;
  [key: string]: any;
  station_id: string;
  station_name: string;
  param1: string;
  param2: string;
  param3: string;
  param4: string;
  param5: string;
}

@Injectable({
  providedIn: 'root',
})
export class StationconfigService {
  private apiUrl = `${environment.apiUrl}/`;

  constructor(private http: HttpClient) {}

  getStationNames(): Observable<StationConfigs[]> {
    return this.http.get<StationConfigs[]>(`${this.apiUrl}getStationConfig`);
  }

  getHomeConfig(): Observable<HomeConfig[]> {
    return this.http.get<HomeConfig[]>(`${this.apiUrl}getHomeConfig`);
  }

  getSensorConfig(): Observable<SensorModel[]> {
    return this.http.get<SensorModel[]>(`${this.apiUrl}getSensorConfig`);
  }
}
