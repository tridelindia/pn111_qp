import { Injectable, NgZone } from '@angular/core';
import { BehaviorSubject, Observable, Subject } from 'rxjs';
import { filter, map } from 'rxjs/operators';
import { BuoyMeasurement } from '../report/report.service';
import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';

export interface LiveSensorPayload {
  type: string;
  timestamp: string;
  data: BuoyMeasurement[];
  byStation: { [stationId: string]: BuoyMeasurement };
  stationsConfig: any[];
}

@Injectable({
  providedIn: 'root',
})
export class WebsocketService {
  private socket: WebSocket | null = null;
  private reconnectInterval = 3000;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private isConnecting = false;
  private manuallyDisconnected = false;

  private liveDataSubject = new BehaviorSubject<LiveSensorPayload | null>(null);
  public liveData$ = this.liveDataSubject.asObservable();

  private cameraLatestSubject = new BehaviorSubject<any>(null);
  public cameraLatest$ = this.cameraLatestSubject.asObservable();

  private cameraImageSubject = new Subject<any>();
  public cameraImage$ = this.cameraImageSubject.asObservable();

  public allStations$: Observable<BuoyMeasurement[]> = this.liveData$.pipe(
    filter(
      (payload): payload is LiveSensorPayload =>
        payload !== null && Array.isArray(payload.data)
    ),
    map((payload) => payload.data)
  );

  constructor(private ngZone: NgZone, private authService: AuthService) {
    this.authService.isAuthenticated$.subscribe((isAuth) => {
      if (isAuth) {
        this.manuallyDisconnected = false;
        this.connect();
      } else {
        this.disconnect();
      }
    });
  }

  private getSocketUrl(): string | null {
    const token = this.authService.getAccessToken();
    if (!token) return null;

    const apiBase = environment.apiUrl.replace(/\/api\/?$/, '');
    let baseWsUrl: string;
    if (!apiBase || apiBase.startsWith('/')) {
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      baseWsUrl = `${protocol}//${window.location.host}/ws`;
    } else {
      baseWsUrl = apiBase.replace(/^http/, 'ws');
    }
    return `${baseWsUrl}?token=${encodeURIComponent(token)}`;
  }

  public connect(): void {
    if (
      this.isConnecting ||
      (this.socket && this.socket.readyState === WebSocket.OPEN) ||
      !this.authService.isAuthenticated()
    ) {
      return;
    }

    const url = this.getSocketUrl();
    if (!url) return;

    this.manuallyDisconnected = false;
    this.isConnecting = true;

    try {
      this.socket = new WebSocket(url);

      this.socket.onopen = () => {
        this.isConnecting = false;
        console.log('[WebsocketService] Connected to real-time sensor WebSocket');
        this.sendMessage({ action: 'GET_LATEST' });
      };

      this.socket.onmessage = (event: MessageEvent) => {
        try {
          const payload = JSON.parse(event.data);
          if (!payload) return;

          if (payload.type === 'CAMERA_LATEST') {
            this.ngZone.run(() => {
              this.cameraLatestSubject.next(payload);
            });
          } else if (payload.type === 'CAMERA_IMAGE') {
            this.ngZone.run(() => {
              this.cameraImageSubject.next(payload);
            });
          } else if (
            payload.type === 'LIVE_SENSOR_DATA' ||
            (!payload.type && payload.data)
          ) {
            this.ngZone.run(() => {
              this.liveDataSubject.next(payload);
            });
          }
        } catch (err) {
          console.error('[WebsocketService] Error parsing incoming message:', err);
        }
      };

      this.socket.onclose = (event: CloseEvent) => {
        this.isConnecting = false;
        this.socket = null;

        if (this.manuallyDisconnected || !this.authService.isAuthenticated()) {
          return;
        }

        if (event.code === 4001) {
          this.authService.refreshAccessToken().subscribe({
            next: () => this.scheduleReconnect(500),
            error: () => {},
          });
          return;
        }

        console.warn(
          `[WebsocketService] Disconnected. Reconnecting in ${this.reconnectInterval / 1000}s...`
        );
        this.scheduleReconnect(this.reconnectInterval);
      };

      this.socket.onerror = (err) => {
        this.isConnecting = false;
        console.error('[WebsocketService] WebSocket error:', err);
        try {
          this.socket?.close();
        } catch (_) {}
      };
    } catch (e) {
      this.isConnecting = false;
      this.scheduleReconnect(this.reconnectInterval);
    }
  }

  private scheduleReconnect(delayMs: number): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, delayMs);
  }

  public disconnect(): void {
    this.manuallyDisconnected = true;
    this.isConnecting = false;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.socket) {
      try {
        this.socket.close(1000, 'Client logged out');
      } catch (_) {}
      this.socket = null;
    }
  }

  public sendMessage(message: any): void {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify(message));
    }
  }

  public getStationLive$(stationId: string): Observable<BuoyMeasurement | null> {
    return this.liveData$.pipe(
      map((payload) => {
        if (!payload || !payload.byStation || !stationId) return null;
        const normalized = stationId.trim();
        return (
          payload.byStation[normalized] ||
          payload.byStation[normalized.toUpperCase()] ||
          payload.byStation[normalized.toLowerCase()] ||
          null
        );
      })
    );
  }

  public getLatestSnapshot(): LiveSensorPayload | null {
    return this.liveDataSubject.value;
  }
}
