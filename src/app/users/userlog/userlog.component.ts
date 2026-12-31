import { CommonModule } from '@angular/common';
import { Component } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { LoggingService } from '../service/users/logging.service';
import { ProgressSpinnerModule } from 'primeng/progressspinner';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { MessageModule } from 'primeng/message';
import { InputTextModule } from 'primeng/inputtext';
import { DropdownModule } from 'primeng/dropdown';
import { CalendarModule } from 'primeng/calendar';
import { StatusCodesService } from '../../../../src/app/status-codes.service';

interface LogEntry {
  timestamp: string;
  userName: string;
  message: string;
  userId: number;
  statusCode: string | null;
  filePath: string | null;
}

interface User {
  id: number;
  name: string;
}

@Component({
    selector: 'app-userlog',
    standalone:true,
    imports: [
      CommonModule, 
      FormsModule, 
      ProgressSpinnerModule,
      ButtonModule,
      CardModule,
      MessageModule,
      InputTextModule,
      DropdownModule,
      CalendarModule
    ],
    providers: [LoggingService, StatusCodesService],
    templateUrl: './userlog.component.html',
    styleUrl: './userlog.component.css'
})
export class UserlogComponent {
  logs: LogEntry[] = [];
  isLoading = true;
  error: string | null = null;
  filteredLogs: LogEntry[] = [];
  searchTerm = '';
  users: User[] = [];
  selectedUser: User | null = null;
  dateRange: Date[] | null = [new Date(), new Date()];
 
  constructor(
    private logService: LoggingService,
    private statusCodesService: StatusCodesService
  ) {}
 
  ngOnInit(): void {
    this.loadLogs();
  }
 
  loadLogs(): void {
    this.isLoading = true;
    this.error = null;
   
    this.logService.getLogs().subscribe({
      next: (response) => {
        if (response[0]?.logs) {
          this.logs = response[0].logs;
          this.filteredLogs = [...response[0].logs];
          this.loadUsers();
        } else {
          this.error = 'Invalid response format';
        }
        this.isLoading = false;
      },
      error: (err) => {
        this.error = 'Failed to load logs. Please try again later.';
        this.isLoading = false;
        console.error(err);
      }
    });
  }
 
  loadUsers(): void {
    const uniqueUsers = new Map<number, User>();
    this.logs.forEach(log => {
      if (!uniqueUsers.has(log.userId)) {
        uniqueUsers.set(log.userId, {
          id: log.userId,
          name: log.userName
        });
      }
    });
    this.users = Array.from(uniqueUsers.values());
  }
 
  filterLogs(): void {
    let filtered = [...this.logs];
   
    if (this.selectedUser) {
      filtered = filtered.filter(log => log.userId === this.selectedUser!.id);
    }
   
    if (this.searchTerm) {
      const term = this.searchTerm.toLowerCase();
      filtered = filtered.filter(log =>
        log.userName.toLowerCase().includes(term) ||
        log.message.toLowerCase().includes(term) ||
        log.timestamp.toLowerCase().includes(term) ||
        log.userId.toString().includes(term)
      );
    }
   
    this.filteredLogs = filtered;
  }
 
  formatDate(timestamp: string): string {
    const date = new Date(timestamp);
    const day = date.getDate().toString().padStart(2, '0');
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const year = date.getFullYear();
    return `${day}-${month}-${year}`;
  }
 
 formatTime(timestamp: string): string {
  const date = new Date(timestamp);
  const hours = this.padZero(date.getHours());
  const minutes = this.padZero(date.getMinutes());
  const seconds = this.padZero(date.getSeconds());
  return `${hours}:${minutes}:${seconds}`;
}
 
padZero(value: number): string {
  return value < 10 ? '0' + value : value.toString();
}
 
 
  resetDateRange(): void {
    this.dateRange = null;
    this.loadLogs();
  }

  filterByDateRange(): void {
    if (!this.dateRange || this.dateRange.length !== 2 || !this.dateRange[0] || !this.dateRange[1]) {
      this.filteredLogs = [...this.logs];
      return;
    }
 
    const [startDate, endDate] = this.dateRange;
    const formattedStartDate = new Date(startDate);
    formattedStartDate.setHours(0, 0, 0, 0);
   
    const formattedEndDate = new Date(endDate);
    formattedEndDate.setHours(23, 59, 59, 999);
 
    this.isLoading = true;
    this.error = null;
 
    this.logService.getLogs(
      formattedStartDate.toISOString(),
      formattedEndDate.toISOString()
    ).subscribe({
      next: (response: any[]) => {
        if (response[0]?.logs) {
          this.logs = response[0].logs;
          this.filteredLogs = [...response[0].logs];
          this.loadUsers();
        } else {
          this.error = 'Invalid response format';
        }
        this.isLoading = false;
      },
      error: (err: Error) => {
        this.error = 'Failed to load logs. Please try again later.';
        this.isLoading = false;
        console.error(err);
      }
    });
  }
 
  getStatusDefinition(code: string | null): string {
    if (!code) return '';
    return this.statusCodesService.getStatusMessage(code);
  }
}
 
