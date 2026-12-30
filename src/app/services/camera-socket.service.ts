import { HttpClient } from '@angular/common/http';
import { Injectable, NgZone } from '@angular/core';
import { BehaviorSubject, Observable } from 'rxjs';
import { distinctUntilChanged, filter, map } from 'rxjs/operators';
import { environment } from '../../environments/environment';
import { AuthService } from './auth.service';
import { WebsocketService } from './websocket.service';

@Injectable({
  providedIn: 'root',
})
export class CameraSocketService {
  public readonly serverUrl: string = environment.apiUrl.replace(
    /\/api\/?$/,
    ''
  );
  public latestImageData: any = null;
  public latestImageUrl: string = '';

  private stationImages: { [station: string]: string } = {};
  private stationImagesSubject = new BehaviorSubject<{
    [station: string]: string;
  }>({});
  public stationImages$ = this.stationImagesSubject.asObservable();

  constructor(
    private ngZone: NgZone,
    private wsService: WebsocketService,
    private http: HttpClient,
    private authService: AuthService
  ) {
    // Receive all latest station camera images when WebSocket connects
    this.wsService.cameraLatest$.subscribe((payload: any) => {
      const list = Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload)
        ? payload
        : [];
      if (list.length > 0) {
        this.ngZone.run(() => {
          this.updateStationImagesBatch(list);
        });
      }
    });

    // Receive live station camera image updates from the backend WebSocket
    this.wsService.cameraImage$.subscribe((data: any) => {
      if (data) {
        this.ngZone.run(() => {
          this.updateSingleStationImage(data);
        });
      }
    });

    this.authService.isAuthenticated$.subscribe((isAuth) => {
      if (isAuth) {
        this.fetchLatestImage();
      } else {
        this.stationImages = {};
        this.latestImageData = null;
        this.latestImageUrl = '';
        this.stationImagesSubject.next({});
      }
    });
  }

  private updateStationImagesBatch(items: any[]): void {
    let updated = false;
    for (const item of items) {
      const stationKey = item?.station?.toString().trim().toUpperCase();
      const url = this.getImageUrl(item);
      if (stationKey && url) {
        this.stationImages[stationKey] = url;
        this.latestImageData = item;
        this.latestImageUrl = url;
        updated = true;
      }
    }
    if (updated) {
      this.stationImagesSubject.next({ ...this.stationImages });
    }
  }

  private updateSingleStationImage(data: any): void {
    const url = this.getImageUrl(data);
    if (!url) return;

    this.latestImageData = data;
    this.latestImageUrl = url;

    const stationKey = data?.station?.toString().trim().toUpperCase();
    if (stationKey) {
      if (this.stationImages[stationKey] === url) return;
      this.stationImages[stationKey] = url;
      this.stationImagesSubject.next({ ...this.stationImages });
    }
  }

  private fetchLatestImage(): void {
    if (!this.authService.isAuthenticated()) return;

    this.http.get<any>(`${this.serverUrl}/api/camera/latest`).subscribe({
      next: (res) => {
        if (res?.data && Array.isArray(res.data) && res.data.length > 0) {
          this.ngZone.run(() => {
            this.updateStationImagesBatch(res.data);
          });
        }
      },
      error: (err) => {
        console.warn('[CameraSocketService] Error fetching latest image:', err);
      },
    });
  }

  getStationImageUrl(stationId: string): string {
    if (!stationId) return '';
    return this.stationImages[stationId.trim().toUpperCase()] || '';
  }

  getStationImage$(stationId: string): Observable<string> {
    const key = (stationId || '').trim().toUpperCase();
    return this.stationImages$.pipe(
      map((images) => images[key] || ''),
      filter((url) => !!url),
      distinctUntilChanged()
    );
  }

  getImageUrl(data: any): string {
    if (!data) return '';
    if (typeof data === 'string') {
      return this.normalizeUrl(data);
    }
    if (data.image) {
      return this.normalizeUrl(data.image);
    }
    if (data.imageUrl) {
      return this.normalizeUrl(data.imageUrl);
    }
    if (data.cameraId && data.date && data.folder && data.fileName) {
      return `${this.serverUrl}/images/${data.cameraId}/${data.date}/${data.folder}/${encodeURIComponent(data.fileName)}`;
    }
    return '';
  }

  private normalizeUrl(url: string): string {
    if (!url) return '';
    if (url.startsWith('data:image')) {
      return url;
    }
    if (url.startsWith('/')) {
      return `${this.serverUrl}${url}`;
    }
    return url.replace(/https?:\/\/[^\/]+/, this.serverUrl);
  }

  onNewImage(): Observable<any> {
    return new Observable((observer) => {
      if (this.latestImageData) {
        observer.next(this.latestImageData);
      }

      const sub = this.wsService.cameraImage$.subscribe((data: any) => {
        if (data) {
          this.updateSingleStationImage(data);
          observer.next(data);
        }
      });

      return () => {
        sub.unsubscribe();
      };
    });
  }
}
