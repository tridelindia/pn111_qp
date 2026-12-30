import { Component, OnInit } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient, HttpClientModule } from '@angular/common/http';
import { environment } from '../../environments/environment';
import { InputTextModule } from 'primeng/inputtext';
import { InputNumberModule } from 'primeng/inputnumber';
import { DropdownModule } from 'primeng/dropdown';
import { ButtonModule } from 'primeng/button';
import { CardModule } from 'primeng/card';
import { TableModule } from 'primeng/table';
import { ToastModule } from 'primeng/toast';
import { MessageService } from 'primeng/api';
import { InputSwitchModule } from 'primeng/inputswitch';
import { InputGroupModule } from 'primeng/inputgroup';
import { InputGroupAddonModule } from 'primeng/inputgroupaddon';
import { MessageModule } from 'primeng/message';
import { TagModule } from 'primeng/tag';
import { DialogModule } from 'primeng/dialog';
import { TextareaModule } from 'primeng/textarea';
import { SelectModule } from 'primeng/select';
import { MultiSelectModule } from 'primeng/multiselect';
import { CheckboxModule } from 'primeng/checkbox';
import { LoggingService } from '../users/service/users/logging.service';
import { ToastrModule, ToastrService } from 'ngx-toastr';

interface Notification {
  id: number;
  station_id: string[];
  station_name: string[];
  user_name: string;
  user_email: string;
  enabled: string;
  user_phone_number: string;
  country_code: string;
  station_parameter_access: Record<string, string[]>;
}

interface Station {
  id: number;
  station_id: string;
  station_name: string;
  warning: string;
  danger: string;
  sensors: string;
}

interface SensorConfig {
  id: number;
  name: string;
  param_name: string;
  unit: string;
  notification: string;
  warning: string;
  danger: string;
}

interface SensorGroup {
  name: string;
  parameters: SensorConfig[];
}

interface StationWithParameters extends Station {
  sensor_groups: SensorGroup[];
}


@Component({
  selector: 'app-notification',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    HttpClientModule,
    InputTextModule,
    InputNumberModule,
    DropdownModule,
    ButtonModule,
    CardModule,
    TableModule,
    ToastModule,
    InputSwitchModule,
    InputGroupModule,
    InputGroupAddonModule,
    MessageModule,
    TagModule,
    DialogModule,
    TextareaModule,
    SelectModule,
    MultiSelectModule,
    CheckboxModule,
  ],
  templateUrl: './notification.component.html',
  styleUrl: './notification.component.css',
  providers: [MessageService, LoggingService],
})
export class NotificationComponent implements OnInit {
  notifications: Notification[] = [];
  filteredNotifications: Notification[] = [];
  searchText: string = '';
  displayAddDialog: boolean = false;
  displayEditDialog: boolean = false;
  selectedNotification: Notification | null = null;
  newNotification: Partial<Notification> = {
    station_id: [],
    station_name: [],
    user_name: '',
    user_email: '',
    enabled: 'true',
    user_phone_number: '',
    country_code: '+974',
    station_parameter_access: {}
  };
  errorMessage: string = '';
  successMessage: string = '';
  stations: StationWithParameters[] = [];
  sensorConfigs: SensorConfig[] = [];
  selectedStations: StationWithParameters[] = [];
  expandedParameterGroups = new Set<string>();

  // stations: Station[] = [
  //   { id: 'ST001', name: 'Station 01' },
  //   { id: 'ST002', name: 'Station 02' },
  //   { id: 'ST003', name: 'Station 03' },
  //   { id: 'ST004', name: 'Station 04' },
  //   { id: 'ST005', name: 'Station 05' }
  // ];

  countryCodes = [
    { code: '+1', name: 'United States' },
    { code: '+44', name: 'United Kingdom' },
    { code: '+971', name: 'United Arab Emirates' },
    { code: '+974', name: 'Qatar' },
    { code: '+966', name: 'Saudi Arabia' },
    { code: '+964', name: 'Iraq' },
    { code: '+965', name: 'Kuwait' },
    { code: '+961', name: 'Lebanon' },
    { code: '+960', name: 'Maldives' },
    { code: '+963', name: 'Syria' },
    { code: '+962', name: 'Jordan' },
    { code: '+960', name: 'Maldives' },
    { code: '+91', name: 'India' },
    { code: '+998', name: 'Uzbekistan' },
    { code: '+996', name: 'Kyrgyzstan' },
    { code: '+995', name: 'Georgia' },
    { code: '+994', name: 'Azerbaijan' },
    { code: '+993', name: 'Turkmenistan' },
  ];

  constructor(
    private http: HttpClient,
    private loggingService: LoggingService,
    private toast: ToastrService
  ) { }

  ngOnInit() {
    this.getStation();
    this.getSensorConfig();
    this.loadNotifications();
  }

  showAddDialog() {
    this.displayAddDialog = true;
    this.clearMessages();
    this.resetNewNotification();
  }

  hideAddDialog() {
    this.displayAddDialog = false;
    this.clearMessages();
    this.resetNewNotification();
  }

  resetNewNotification() {
    this.newNotification = {
      station_id: [],
      station_name: [],
      user_name: '',
      user_email: '',
      enabled: 'true',
      user_phone_number: '',
      country_code: '+974',
      station_parameter_access: {}
    };
  }

  applyFilter() {
    if (!this.searchText) {
      this.filteredNotifications = this.notifications;
      return;
    }

    const searchLower = this.searchText.toLowerCase();
    this.filteredNotifications = this.notifications.filter((notification) => {
      return (
        notification.station_id.some((id) =>
          id.toLowerCase().includes(searchLower)
        ) ||
        notification.station_name.some((name) =>
          name.toLowerCase().includes(searchLower)
        ) ||
        notification.user_name.toLowerCase().includes(searchLower) ||
        notification.user_email.toLowerCase().includes(searchLower) ||
        notification.user_phone_number.toLowerCase().includes(searchLower)
      );
    });
  }

  loadNotifications() {
    this.http.get(`${environment.apiUrl}/getAllNotifications`).subscribe({
      next: (response: any) => {
        if (response.success) {
          this.notifications = response.data;
          this.filteredNotifications = this.notifications;
          console.log('Notifications array:', this.notifications);
        } else {
          console.error('API returned success: false');
          this.errorMessage =
            'Failed to load notifications: API returned error';
        }
      },
      error: (error) => {
        console.error('Error loading notifications:', error);
        this.errorMessage = 'Failed to load notifications: ' + error.message;
      },
    });
  }

  addNotification() {
    const {
      station_id,
      user_name,
      user_email,
      user_phone_number,
      country_code,
    } = this.newNotification;

    // Trim all input values
    const name = user_name?.trim();
    const email = user_email?.trim();
    const phone = user_phone_number?.trim();

    // Reset messages
    this.errorMessage = '';
    this.successMessage = '';

    // Validate required fields
    if (!station_id || !name || !email || !phone || !country_code) {
      this.errorMessage = 'All fields are required';
      return;
    }

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(email)) {
      this.errorMessage = 'Please enter a valid email address';
      return;
    }

    // Validate phone number
    const phoneRegex = /^[0-9]{10}$/;
    if (!phoneRegex.test(phone)) {
      this.errorMessage = 'Phone number must be exactly 10 digits and numeric';
      return;
    }

    console.log(this.newNotification);
    if (
      !this.newNotification.station_id ||
      !this.newNotification.station_name ||
      !this.newNotification.user_email ||
      !this.newNotification.user_name
    ) {
      this.errorMessage = 'Station, Name, and Email are required';
      return;
    }

    if (
      this.newNotification.user_phone_number &&
      this.newNotification.user_phone_number.length > 10
    ) {
      this.errorMessage = 'Phone number must be 10 digits or less';
      return;
    }

    this.http
      .post(`${environment.apiUrl}/addNotification`, this.newNotification)
      .subscribe({
        next: (response: any) => {
          if (response.success) {
            this.successMessage = 'Notification added successfully';
            this.toast.success(
              'New User added Successfully'
            );
            this.hideAddDialog();
            this.loadNotifications();
            // Add log
            const currentUserStr = localStorage.getItem('currentUser');
            if (currentUserStr) {
              const currentUser = JSON.parse(currentUserStr);
              this.loggingService
                .addLog(
                  currentUser.username,
                  `New notification has been added`,
                  currentUser.id,
                  'N001',
                  'notification.component.ts/addNotification'
                )
                .subscribe({
                  next: () => console.log('Activity logged successfully'),
                  error: (err) => console.error('Failed to log activity', err),
                });
            }
          }
        },
        error: (error) => {
          this.errorMessage = 'Failed to add notification';
          console.error('Error adding notification:', error);
        },
      });
  }

  deleteNotification(id: number) {
    if (!confirm('Are you sure you want to delete this notification?')) {
      return;
    }

    this.http
      .delete(`${environment.apiUrl}/deleteNotification/${id}`)
      .subscribe({
        next: (response: any) => {
          if (response.success) {
            this.successMessage = 'Notification deleted successfully';
            this.loadNotifications();
            // Add log
            const currentUserStr = localStorage.getItem('currentUser');
            if (currentUserStr) {
              const currentUser = JSON.parse(currentUserStr);
              this.loggingService
                .addLog(
                  currentUser.username,
                  `Notification has been deleted`,
                  currentUser.id,
                  'N003',
                  'notification.component.ts/deleteNotification'
                )
                .subscribe({
                  next: () => console.log('Activity logged successfully'),
                  error: (err) => console.error('Failed to log activity', err),
                });
            }
          }
          this.toast.success('Notification Deleted Successfully');
        },
        error: (error) => {
          this.errorMessage = 'Failed to delete notification';
          console.error('Error deleting notification:', error);
        },
      });
  }


  getStation() {
    this.http.get<any[]>(
      `${environment.apiUrl}/getStationConfig`
    ).subscribe({
      next: (response) => {
        console.log('Stations loaded:', response);

        this.stations = response.map((station: any) => ({
          ...station,
          sensor_groups: []
        }));

        this.buildStationParameters();

        if (this.displayEditDialog) {
          this.updateSelectedStations();
        }
      },
      error: (error) => {
        console.error('Error fetching stations:', error);
        this.stations = [];
      }
    });
  }

  getSensorConfig() {
    this.http.get<any[]>(
      `${environment.apiUrl}/getSensorConfig`
    ).subscribe({
      next: (response) => {
        console.log('Sensor configurations:', response);

        this.sensorConfigs = response;

        this.buildStationParameters();
      },
      error: (error) => {
        console.error('Error fetching sensor configurations:', error);
        this.sensorConfigs = [];
      }
    });
  }


  buildStationParameters() {

    if (!this.stations.length || !this.sensorConfigs.length) {
      return;
    }

    this.stations = this.stations.map((station) => {

      const sensorNames = (station.sensors || '')
        .split(',')
        .map(name => name.trim().toLowerCase())
        .filter(name => name.length > 0);

      const sensorGroups = sensorNames.map(sensorName => {

        const parameters = this.sensorConfigs.filter(sensor =>
          sensor.name?.trim().toLowerCase() === sensorName
        );

        return {
          name: sensorName,
          parameters: parameters
        };
      });

      const existingParamNames = new Set(
        sensorGroups.flatMap(g =>
          (g.parameters || []).map((p: any) => String(p.param_name || '').trim().toLowerCase())
        )
      );

      const alertParams: any[] = [];
      if (!existingParamNames.has('leak_detection')) {
        alertParams.push({ param_name: 'leak_detection', name: 'system alerts' });
      }
      if (!existingParamNames.has('intrusion_detection')) {
        alertParams.push({ param_name: 'intrusion_detection', name: 'system alerts' });
      }
      if (alertParams.length > 0) {
        sensorGroups.push({
          name: 'system alerts',
          parameters: alertParams
        });
      }

      return {
        ...station,
        sensor_groups: sensorGroups
      };
    });

    console.log('Stations with parameters:', this.stations);

    this.updateSelectedStations();
  }


  toggleNotificationStatus(notification: Notification) {
    const newStatus = notification.enabled === 'true' ? 'false' : 'true';
    this.http
      .put(
        `${environment.apiUrl}/updateNotificationStatus/${notification.id}`,
        {
          ...notification,
          enabled: newStatus,
        }
      )
      .subscribe({
        next: (response: any) => {
          if (response.success) {
            this.successMessage = 'Notification status updated successfully';
            this.loadNotifications();
          }
          // Add log
          const currentUserStr = localStorage.getItem('currentUser');
          if (currentUserStr) {
            const currentUser = JSON.parse(currentUserStr);
            this.loggingService
              .addLog(
                currentUser.username,
                `Notification status has been updated`,
                currentUser.id,
                'N004',
                'notification.component.ts/toggleNotificationStatus'
              )
              .subscribe({
                next: () => console.log('Activity logged successfully'),
                error: (err) => console.error('Failed to log activity', err),
              });
          }
        },
        error: (error) => {
          this.errorMessage = 'Failed to update notification status';
          console.error('Error updating notification status:', error);
        },
      });
  }

  clearMessages() {
    this.errorMessage = '';
    this.successMessage = '';
  }

  onStationChange(event: any) {
    const selectedIds: string[] = event.value || [];

    const selectedStations = this.stations.filter((station) =>
      selectedIds.includes(station.station_id)
    );

    this.newNotification.station_id = selectedIds;

    this.newNotification.station_name = selectedStations.map(
      (station) => station.station_name
    );

    const currentAccess =
      this.newNotification.station_parameter_access || {};

    const updatedAccess: Record<string, string[]> = {};

    selectedStations.forEach((station) => {
      updatedAccess[station.station_id] =
        currentAccess[station.station_id] || [];
    });

    this.newNotification.station_parameter_access = updatedAccess;

    this.selectedStations = selectedStations;
  }

  isParameterSelected(
    stationId: string,
    paramName: string
  ): boolean {
    return (
      this.newNotification.station_parameter_access?.[stationId] || []
    ).includes(paramName);
  }


  toggleParameter(
    stationId: string,
    paramName: string,
    checked: boolean
  ) {
    if (!this.newNotification.station_parameter_access) {
      this.newNotification.station_parameter_access = {};
    }

    const selectedParameters =
      this.newNotification.station_parameter_access[stationId] || [];

    if (checked) {
      if (!selectedParameters.includes(paramName)) {
        selectedParameters.push(paramName);
      }
    } else {
      this.newNotification.station_parameter_access[stationId] =
        selectedParameters.filter((p) => p !== paramName);
      return;
    }

    this.newNotification.station_parameter_access[stationId] =
      selectedParameters;
  }

  areAllParametersSelected(): boolean {
    if (!this.selectedStations || this.selectedStations.length === 0) {
      return false;
    }

    let hasAnyParam = false;
    for (const station of this.selectedStations) {
      for (const group of station.sensor_groups || []) {
        for (const param of group.parameters || []) {
          hasAnyParam = true;
          if (!this.isParameterSelected(station.station_id, param.param_name)) {
            return false;
          }
        }
      }
    }

    return hasAnyParam;
  }

  toggleAllParameters(checked: boolean) {
    if (!this.newNotification.station_parameter_access) {
      this.newNotification.station_parameter_access = {};
    }

    for (const station of this.selectedStations) {
      if (checked) {
        const allParams = new Set<string>();
        for (const group of station.sensor_groups || []) {
          for (const param of group.parameters || []) {
            allParams.add(param.param_name);
          }
        }
        this.newNotification.station_parameter_access[station.station_id] =
          Array.from(allParams);
      } else {
        this.newNotification.station_parameter_access[station.station_id] = [];
      }
    }
  }

  areAllSensorParametersSelected(
    stationId: string,
    parameters: { param_name: string }[]
  ): boolean {
    if (!parameters || parameters.length === 0) {
      return false;
    }
    return parameters.every((param) =>
      this.isParameterSelected(stationId, param.param_name)
    );
  }

  toggleSensorParameters(
    stationId: string,
    parameters: { param_name: string }[],
    checked: boolean
  ) {
    if (!this.newNotification.station_parameter_access) {
      this.newNotification.station_parameter_access = {};
    }

    const current =
      this.newNotification.station_parameter_access[stationId] || [];
    const sensorParamNames = (parameters || []).map((p) => p.param_name);

    if (checked) {
      const merged = new Set([...current, ...sensorParamNames]);
      this.newNotification.station_parameter_access[stationId] =
        Array.from(merged);
    } else {
      this.newNotification.station_parameter_access[stationId] =
        current.filter((p) => !sensorParamNames.includes(p));
    }
  }


  getParameterNames(
    notification: Notification,
    stationId: string
  ): string[] {
    return notification.station_parameter_access?.[stationId] || [];
  }


  showEditDialog(notification: Notification) {

    this.selectedNotification = { ...notification };

    const rawPhone = String(notification.user_phone_number || '').trim();
    let extractedCountryCode = notification.country_code || '';
    let localPhoneNumber = rawPhone;

    if (!extractedCountryCode && rawPhone) {
      const sortedCodes = [...this.countryCodes].sort(
        (a, b) => b.code.length - a.code.length
      );
      const matched = sortedCodes.find((c) => rawPhone.startsWith(c.code));
      if (matched) {
        extractedCountryCode = matched.code;
        localPhoneNumber = rawPhone.slice(matched.code.length);
      } else {
        extractedCountryCode = '+974';
      }
    } else if (extractedCountryCode && rawPhone.startsWith(extractedCountryCode)) {
      localPhoneNumber = rawPhone.slice(extractedCountryCode.length);
    }

    this.newNotification = {
      ...notification,
      country_code: extractedCountryCode || '+974',
      user_phone_number: localPhoneNumber,

      station_id: Array.isArray(notification.station_id)
        ? [...notification.station_id]
        : [],

      station_name: Array.isArray(notification.station_name)
        ? [...notification.station_name]
        : [],

      station_parameter_access: notification.station_parameter_access
        ? JSON.parse(JSON.stringify(notification.station_parameter_access))
        : {}
    };

    this.displayEditDialog = true;
    this.clearMessages();

    this.updateSelectedStations();
  }


  private updateSelectedStations() {

    const selectedIds = this.newNotification.station_id || [];

    this.selectedStations = this.stations.filter(station =>
      selectedIds.includes(station.station_id)
    );

    this.newNotification.station_name = this.selectedStations.map(
      station => station.station_name
    );
  }

  hideEditDialog() {
    this.displayEditDialog = false;
    this.clearMessages();
    this.newNotification = {
      station_id: [],
      station_name: [],
      user_name: '',
      user_email: '',
      enabled: 'true',
      user_phone_number: '',
      country_code: '+974',
    };
    this.selectedNotification = null;
  }

  updateNotification() {
    // Reset messages
    this.errorMessage = '';
    this.successMessage = '';

    const {
      station_id,
      station_name,
      user_name,
      user_email,
      user_phone_number,
    } = this.newNotification;

    const name = String(user_name || '').trim();
    const email = String(user_email || '').trim();
    const phone = String(user_phone_number || '').trim();

    // Check if all required fields are filled
    if (!station_id || !station_name || !name || !email || !phone) {
      this.errorMessage = 'All fields are required.';
      return;
    }

    // Email format validation
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
    if (!emailRegex.test(email)) {
      this.errorMessage = 'Please enter a valid email address.';
      return;
    }

    // Phone number validation (10 digits and numeric only)
    const phoneRegex = /^\+?[0-9]{1,14}$/;
    if (!phoneRegex.test(phone)) {
      this.errorMessage = 'Enter a valid Phone number.';
      return;
    }

    if (
      !this.newNotification.station_id ||
      !this.newNotification.station_name ||
      !this.newNotification.user_email ||
      !this.newNotification.user_name
    ) {
      this.errorMessage = 'Station, Name, and Email are required';
      return;
    }

    if (
      this.newNotification.user_phone_number &&
      this.newNotification.user_phone_number.length > 15
    ) {
      this.errorMessage = 'Phone number must be 15 digits or less';
      return;
    }

    this.http
      .put(
        `${environment.apiUrl}/updateNotification/${this.selectedNotification?.id}`,
        this.newNotification
      )
      .subscribe({
        next: (response: any) => {
          if (response.success) {
            this.successMessage = 'Notification updated successfully';
            this.hideEditDialog();
            this.loadNotifications();
          }
          // Add log
          const currentUserStr = localStorage.getItem('currentUser');
          if (currentUserStr) {
            const currentUser = JSON.parse(currentUserStr);
            this.loggingService
              .addLog(
                currentUser.username,
                `Notification data has been updated`,
                currentUser.id,
                'N002',
                'notification.component.ts/updateNotification'
              )
              .subscribe({
                next: () => console.log('Activity logged successfully'),
                error: (err) => console.error('Failed to log activity', err),
              });
          }
          this.toast.success('Notification Updated Successfully');
        },
        error: (error) => {
          this.errorMessage = 'Failed to update notification';
          console.error('Error updating notification:', error);
        },
      });
  }

  hasNotificationPermission(permission: string): boolean {
    const permissionsStr = localStorage.getItem('permissions');
    if (!permissionsStr) return false;

    try {
      const permissions = JSON.parse(permissionsStr);
      const notificationPermissions = permissions['Notification'];
      return (
        notificationPermissions && notificationPermissions.includes(permission)
      );
    } catch (e) {
      console.error('Error parsing permissions', e);
      return false;
    }
  }

  toggleParameterList(notificationId: number, stationId: string): void {
    const key = `${notificationId}_${stationId}`;

    if (this.expandedParameterGroups.has(key)) {
      this.expandedParameterGroups.delete(key);
    } else {
      this.expandedParameterGroups.add(key);
    }
  }

  isParameterListExpanded(
    notificationId: number,
    stationId: string
  ): boolean {
    const key = `${notificationId}_${stationId}`;
    return this.expandedParameterGroups.has(key);
  }
}
