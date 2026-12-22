import { Injectable, NgZone } from '@angular/core';
import { io, Socket } from 'socket.io-client';
import { BehaviorSubject, Observable } from 'rxjs';
import { distinctUntilChanged, filter, map } from 'rxjs/operators';

@Injectable({
  providedIn: 'root'
})
export class CameraSocketService {

  private socket: Socket;
  public readonly serverUrl: string = 'http://trideltechnologiesindia.com:5055';
  public latestImageData: any = null;
  public latestImageUrl: string = '';

  private stationImages: { [station: string]: string } = {};
  private stationImagesSubject = new BehaviorSubject<{ [station: string]: string }>({});
  public stationImages$ = this.stationImagesSubject.asObservable();

  constructor(private ngZone: NgZone) {
    this.socket = io(
      this.serverUrl,
      {
        transports: ['websocket', 'polling'],
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 2000
      }
    );

    this.socket.on('connect', () => {
      console.log('Camera WebSocket connected');
    });

    this.socket.on('disconnect', () => {
      console.log('Camera WebSocket disconnected');
    });

    // Server emits all latest station images on connection
    this.socket.on('camera:latest', (payload: any) => {
      const list = Array.isArray(payload?.data) ? payload.data : (Array.isArray(payload) ? payload : []);
      if (list.length > 0) {
        this.ngZone.run(() => {
          this.updateStationImagesBatch(list);
        });
      }
    });

    // Server broadcasts individual station image updates
    this.socket.on('camera:image', (data: any) => {
      this.ngZone.run(() => {
        this.updateSingleStationImage(data);
      });
    });

    // Fetch latest images immediately on startup as HTTP fallback
    this.fetchLatestImage();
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
      this.stationImages[stationKey] = url;
      this.stationImagesSubject.next({ ...this.stationImages });
    }
  }

  private fetchLatestImage(): void {
    if (typeof fetch !== 'undefined') {
      fetch(`${this.serverUrl}/api/latest`)
        .then(res => res.json())
        .then(res => {
          if (res?.data && Array.isArray(res.data) && res.data.length > 0) {
            this.ngZone.run(() => {
              this.updateStationImagesBatch(res.data);
            });
          }
        })
        .catch(err => {
          console.warn('[CameraSocketService] Error fetching latest image:', err);
        });
    }
  }

  getStationImageUrl(stationId: string): string {
    if (!stationId) return '';
    return this.stationImages[stationId.trim().toUpperCase()] || '';
  }

  getStationImage$(stationId: string): Observable<string> {
    const key = (stationId || '').trim().toUpperCase();
    return this.stationImages$.pipe(
      map(images => images[key] || ''),
      filter(url => !!url),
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
    // Replace any placeholder host (like camera-api.yourdomain.com) with the real server URL
    return url.replace(/https?:\/\/[^\/]+/, this.serverUrl);
  }

  onNewImage(): Observable<any> {
    return new Observable(observer => {
      if (this.latestImageData) {
        observer.next(this.latestImageData);
      }

      const handler = (data: any) => {
        this.ngZone.run(() => {
          this.updateSingleStationImage(data);
          observer.next(data);
        });
      };

      this.socket.on('camera:image', handler);

      return () => {
        this.socket.off('camera:image', handler);
      };
    });
  }
}
