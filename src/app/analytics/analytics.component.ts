import { CommonModule } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import { Component, OnInit } from '@angular/core';
import { TestChartComponent } from "./test-chart/test-chart.component";
import { Chart2Component } from "./chart2/chart2.component";
import { WindChartComponent } from "./wind-chart/wind-chart.component";
import { ScatterComponent } from "./scatter/scatter.component";
import { parameter } from 'three/webgpu';
import { BuoyData, GlobalDataService } from '../global-data/global-data.component';
import { MultiSelectModule } from 'primeng/multiselect';
import { FormsModule } from '@angular/forms';
import { ScrollingModule } from '@angular/cdk/scrolling';
import { MultiAxisComponent } from "../analisys/home/multi-axis/multi-axis.component";
import { SingleAxisComponent } from "../analisys/home/single-axis/single-axis.component";
import { ScatterAxisComponent } from "../analisys/home/scatter-axis/scatter-axis.component";
import { RosePlotComponent } from "../analisys/home/rose-plot/rose-plot.component";
import { DirectionChartComponent } from "./direction-chart/direction-chart.component";
import { ReportService } from '../report/report.service';
import { forkJoin } from 'rxjs';
import { DatePickerModule } from 'primeng/datepicker';
import { ToastrService } from 'ngx-toastr';
import { ToastModule } from 'primeng/toast';
import { LayoutComponent } from '../layout/layout.component';
import { DropdownModule } from 'primeng/dropdown';
import { DropdownChangeEvent } from 'primeng/dropdown';
import { environment } from '../../environments/environment';

interface param {
  param_name: string;
  name: string;
}
interface scatData {
  xDate: string; yDate: string; direction: number
}
interface Station {
  stationId: string; name: string;
}
export interface singleAxis {
  name: string;
  value: string;
  DateTime: string
}
export interface MultiAxis {
  name1: string;
  name2: string;
  value1: string;
  value2: string;
  timestamps: string;
}
export interface ScatterAxis {
  name1: string;
  name2: string;
  value1: string;
  value2: string;
}
export interface PolarAxis {
  name: string;
  speed: string;
  direction: string;

}

@Component({
  selector: 'app-analytics',
  standalone: true,
  imports: [CommonModule, DatePickerModule, ToastModule, FormsModule, ScrollingModule, TestChartComponent, Chart2Component, WindChartComponent, ScatterComponent, MultiSelectModule, FormsModule, MultiAxisComponent, SingleAxisComponent, ScatterAxisComponent, RosePlotComponent, FormsModule, DropdownModule, DirectionChartComponent],
  templateUrl: './analytics.component.html',
  styleUrl: './analytics.component.css'
})
export class AnalyticsComponent implements OnInit {
  selectedSensor: string = 'oceanography';
  listparams: param[] = [];
  stations: Station[] = [];
  ssstations: any[] = [];
  selectedStation: string[] = ['M10'];
  filteredparams: param[] = [];
  selectedParams: param[] = [];
  isSingleView: boolean = true;
  numberr: number = 4;
  isSelectParams: boolean = false;
  selectedPlot: string = 'line';
  scatData: scatData[] = []
  Buoy: BuoyData[] = [];

  isLoad: boolean = false;
  showMean: boolean = false;

  isPolar: boolean = false;
  items = Array.from({ length: 1000 }, (_, i) => `Item #${i}`);
  selectedMultiStationParam!: string;

  isCurrent: boolean = false;
  selectedBin!: string;
  Bins: any[] = [];

  singleStation: string = 'M10';
  parametres: string[] = [];
  sensorData: any[] = [];
  buoyData: any[] = [];
  isSingleLoad: boolean = false;
  isMultiLoading: boolean = true;
  isScatterLoading: boolean = false;
  isPolarLoading: boolean = false;
  isSingledirection: boolean = true;

  selectedparam!: string;
  selectedMultix1!: string;
  selectedMultix2!: string;

  selectedScactterX!: string;
  selectedScatterY!: string;
  singleAxis: singleAxis[] = []
  multiAxis: MultiAxis[] = []
  scatterAxis: ScatterAxis[] = [];
  PolarAxis: PolarAxis[] = [];
  PolarAxis2: PolarAxis[] = [];
  // selectedDate!:string;
  multiStationData!: {
    param_name: string,
    values: { [key: string]: string[] },
    datetime: string[]
  };
  // pickerState: string = 'date';
  pickerState: 'date' | 'week' | 'month' | 'year' = 'date';



  // bin selection
  selectedMultix1Display: string = '';
  selectedMultix2Display: string = '';

  filteredMultix1Params: any[] = [];
  filteredMultix2Params: any[] = [];
  filteredScatterXParams: any[] = [];
  filteredScatterYParams: any[] = [];

  // Actual values to query BuoyData (like "current_speed_bin_1")
  selectedMultix1Actual: string = '';
  selectedMultix2Actual: string = '';

  // Flags and bins
  isMultiy1_current: boolean = false;
  isMultiy2_current: boolean = false;
  selectedBin_multiy1: string = '';
  selectedBin_multiy2: string = '';

  temp_multiy1!: string;
  temp_multiy2!: string;

  plotOptions = [
    { label: 'Line', value: 'line' },
    { label: 'Bar', value: 'bar' }, // optional
    { label: 'Bubble', value: 'scatter' }
  ];

  get y1Model() {
    return this.isMultiy1_current ? this.temp_multiy1 : this.selectedMultix1;
  }
  get y2Model() {
    return this.isMultiy2_current ? this.temp_multiy2 : this.selectedMultix2;
  }
  changewithMultiBin_y1() {
    console.log(this.selectedBin_multiy1);
    switch (this.selectedBin_multiy1) {
      case 'profile1':
        this.selectedMultix1 = this.selectedMultix1.includes('speed') ? 'current_speed_bin_1' : 'current_direction_bin_1';
        this.isMultiLoading = true;
        setTimeout(() => {
          this.assignMultiAxis(this.selectedMultix1, this.selectedMultix2);
          // this.assignSingleAxis(this.selectedparam);

        }, 100);
        break;
      case 'profile2':
        this.selectedMultix1 = this.selectedMultix1.includes('speed') ? 'current_speed_bin_2' : 'current_direction_bin_2';
        this.isMultiLoading = true;
        setTimeout(() => {
          // this.assignSingleAxis(this.selectedMultix1);
          this.assignMultiAxis(this.selectedMultix1, this.selectedMultix2);
        }, 100);
        break;
      case 'profile3':
        this.selectedMultix1 = this.selectedMultix1.includes('speed') ? 'current_speed_bin_3' : 'current_direction_bin_3';
        this.isMultiLoading = true;
        setTimeout(() => {
          // this.assignSingleAxis(this.selectedparam);
          this.assignMultiAxis(this.selectedMultix1, this.selectedMultix2);
        }, 100);
        break;
      case 'profile4':
        this.selectedMultix1 = this.selectedMultix1.includes('speed') ? 'current_speed_bin_4' : 'current_direction_bin_4';
        this.isMultiLoading = true;
        setTimeout(() => {
          // this.assignSingleAxis(this.selectedparam);
          this.assignMultiAxis(this.selectedMultix1, this.selectedMultix2);
        }, 100);
        break;
      case 'profile5':
        this.selectedMultix1 = this.selectedMultix1.includes('speed') ? 'cell_5_speed' : 'cell_5_dir';
        this.isMultiLoading = true;
        setTimeout(() => {
          // this.assignSingleAxis(this.selectedparam);
          this.assignMultiAxis(this.selectedMultix1, this.selectedMultix2);
        }, 100);
        break;
      default:
        break;
    }
    console.log("param", this.selectedMultix1)
  }


  changewithMultiBin_y2() {
    console.log(this.selectedBin_multiy1);
    switch (this.selectedBin_multiy1) {
      case 'profile1':
        this.selectedMultix2 = this.selectedMultix2.includes('speed') ? 'current_speed_bin_1' : 'current_direction_bin_1';
        this.isMultiLoading = true;
        setTimeout(() => {
          this.assignMultiAxis(this.selectedMultix1, this.selectedMultix2);

        }, 100);
        break;
      case 'profile2':
        this.selectedMultix2 = this.selectedMultix2.includes('speed') ? 'current_speed_bin_2' : 'current_direction_bin_2';
        this.isMultiLoading = true;
        setTimeout(() => {
          this.assignMultiAxis(this.selectedMultix1, this.selectedMultix2);

        }, 100);
        break;
      case 'profile3':
        this.selectedMultix2 = this.selectedMultix2.includes('speed') ? 'current_speed_bin_3' : 'current_direction_bin_3';
        this.isMultiLoading = true;
        setTimeout(() => {
          this.assignMultiAxis(this.selectedMultix1, this.selectedMultix2);

        }, 100);
        break;
      case 'profile4':
        this.selectedMultix2 = this.selectedMultix2.includes('speed') ? 'current_speed_bin_4' : 'current_direction_bin_4';
        this.isMultiLoading = true;
        setTimeout(() => {
          this.assignMultiAxis(this.selectedMultix1, this.selectedMultix2);

        }, 100);
        break;
      case 'profile5':
        this.selectedMultix2 = this.selectedMultix2.includes('speed') ? 'cell_5_speed' : 'cell_5_dir';
        this.isMultiLoading = true;
        setTimeout(() => {
          this.assignMultiAxis(this.selectedMultix1, this.selectedMultix2);

        }, 100);
        break;
      default:
        break;
    }
    console.log("param", this.selectedMultix2)
  }





  // onPickerTap(state:string){
  //   this.pickerState = state
  // }
  changeMultiStation() {
    console.log("Selected station IDs:", this.selectedStation);
    console.log("All station configs:", this.ssstations);

    const selectedStations = this.selectedStation.map(stationId =>
      this.ssstations.find(s => s.station_id === stationId)
    );

    const bools: boolean[] = selectedStations.map(station => {
      if (!station || !station.sensors) return false;
      const sensors = station.sensors.toLowerCase().split(',').map((s: string) => s.trim());
      return sensors.includes('meteorology');
    });

    console.log("Stations with meteorology:", bools);

    // If you want to check if **all** stations have meteorology:
    const allHaveMeteorology = bools.every(val => val === true);
    if (this.selectedSensor === 'meteriology') {
      this.selectedSensor = 'oceanography';
    }
    this.isMeteriology = allHaveMeteorology;
    console.log("All stations have meteorology:", allHaveMeteorology);
    if (!allHaveMeteorology) {
      this.onSelectSensor('oceanography')
    }
    // Or check if any is missing:
    const anyMissingMeteorology = bools.includes(false);
    console.log("Any station missing meteorology:", anyMissingMeteorology);
  }


  isMultiCurrent: boolean = false
  changetiMultiStationView(val: string) {
    this.isLoad = true;
    if (this.selectedMultiStationParam.includes('current')) {
      if (val === 'init') {
        this.selectedBin = this.Bins[0].name;
      }
      this.isMultiCurrent = true;

      this.changewithBinCompare('')
    } else {
      this.isMultiCurrent = false;
    }
    const selectedParam = this.selectedMultiStationParam?.toLowerCase();

    const requests = this.selectedStation.map(stationId =>
      this.reportService.getAllstationData(stationId, this.fromDate, this.toDate)
    );

    forkJoin(requests).subscribe(
      (responses: any[]) => {
        const result: {
          param_name: string;
          values: { [key: string]: string[] };
          datetime: string[];
        } = {
          param_name: selectedParam,
          values: {},
          datetime: []
        };

        responses.forEach((stationData: any[], index: number) => {
          const vKey = `v${index + 1}`;
          result.values[vKey] = stationData.map(entry => {
            const val = entry[selectedParam];
            return (val !== null && val !== undefined) ? String(val) : '';
          });

          if (index === 0) {
            result.datetime = stationData.map(entry => entry.datetime);
          }
        });

        this.multiStationData = result;
        this.isLoad = false;
        if (this.selectedMultiStationParam.includes('current_speed')) {
          this.selectedMultiStationParam = 'current_speed';

        } else if (this.selectedMultiStationParam.includes('current_direction')) {
          this.selectedMultiStationParam = 'current_direction';
        }
        console.log('Final Structured Data:', result, this.selectedMultiStationParam);
      },
      error => {
        console.error('Error fetching station data:', error);
        this.isLoad = false;
      }
    );
  }


  count: number = 0
  isSubmitButton() {
    this.polarNumber = 0;
    this.isCurrentPolar = false;
    this.isPolarLoading = true;
    this.isLoadingCurrentPolar = true;
    this.isTest();
    setTimeout(() => {
      this.isTest();
    }, 150);
  }
  isTest() {
    setTimeout(() => {

      this.isLoad = true;
      console.log("selected Stations", this.selectedStation)
      this.changetiMultiStationView('');
      if (this.isSingleView) {
        this.fetchSensorData()
        // this.onPlotSelect(event, this.selectedPlot)
      }

      // if(this.count !== 0){
      //   setTimeout(() => {
      //     this.numberr = this.selectedParams.length;
      //     console.log(this.numberr)
      //     const stringList: string[] = [];
      //     for (let index = 0; index < this.selectedParams.length; index++) {
      //       stringList.push(
      //         this.selectedParams[index].param_name
      //       )
      //     } 

      //     const word1 = "_direction";
      //     const word2 = "_height";

      //     // Find if any string contains either of the two words
      //     const matchedStrings = stringList.filter(str =>
      //       str.toLowerCase().includes(word1.toLowerCase()) ||
      //       str.toLowerCase().includes(word2.toLowerCase())
      //     );
      //     const matchFound = stringList.some(str =>
      //       str.toLowerCase().includes(word1.toLowerCase()) ||
      //       str.toLowerCase().includes(word2.toLowerCase())
      //     );

      //     console.log("match",matchedStrings);
      //     if(matchFound){
      //       console.log(matchedStrings.length);
      //       this.selectedParams = [];
      //       for(let i=0; i<matchedStrings.length; i++){

      //         const filter = this.listparams.filter(item=> item.param_name === matchedStrings[i])
      //         this.selectedParams.push(
      //           filter[i]
      //         )
      //         // this.selectedParams = this.listparams.filter(item=> item.param_name === matchedStrings[1])
      //       }
      //       this.numberr = 2;
      //       this.isPolar = true;

      //     }else{

      //       this.isPolar = false;
      //     }
      //     this.isLoad = false;

      //     }, 100);
      // // }


      //   const startDate= new Date(this.selectedDate[0]);
      //   startDate.setHours(0,0,0,0);

      //   const endDate = new Date(this.selectedDate[1]);
      //   endDate.setHours(23,59,0,0);
      //   // console.log("date", this.selectedDate, startDate.toLocaleString(), endDate.toISOString())
      //   this.count = this.count +1;
      //   this.singleStation = this.singleStation
    }, 100);
  }

  isViewChange(value: string) {
    const startDate = new Date();
    startDate.setHours(0, 0, 0, 0);

    const endDate = new Date();
    endDate.setHours(23, 59, 0, 0);

    this.fromDate = startDate.toISOString();
    this.toDate = endDate.toISOString();

    if (value == 'single') {
      this.selectedStation = [];
      this.selectedMultiStationParam = this.filteredparams[0].param_name
      this.isSingleView = true;
    } else {
      this.isSingleView = false;
      this.selectedMultiStationParam = this.filteredparams[0].param_name
      this.selectedStation = [this.stations[0].stationId]
      this.changetiMultiStationView('')
    }
    setTimeout(() => {
      console.log("sss", this.stations, this.singleStation, this.selectedStation);
      const selectedStationn = this.stations.filter(item => item.name == this.singleStation);
      const sstat = this.ssstations.filter(item => item.station_name === this.singleStation)
      if (value === 'single') {

        this.isMeteriology = sstat[0].sensors.includes('meteorology');
      } else {
        const stat = this.stations.filter(item => item.name === this.selectedStation[0]);
        const ssdgstat = this.ssstations.filter(item => item.station_name === this.selectedStation[0])

        this.isMeteriology = ssdgstat[0].sensors.includes('meteorology');
      }
    }, 100);
  }
  fromDate!: string;
  toDate!: string;
  selectedDate!: Date | Date[];
  // pickerState: string = 'date';

  get calendarView(): 'date' | 'month' | 'year' {
    if (this.pickerState === 'month') return 'month';
    if (this.pickerState === 'year') return 'year';
    return 'date';
  }

  get selectionMode(): 'single' | 'range' {
    return this.pickerState === 'date' || this.pickerState === 'week' ? 'range' : 'single';
  }

  get dateFormat(): string {
    if (this.pickerState === 'month') return 'MM yy';
    if (this.pickerState === 'year') return 'yy';
    return 'dd-mm-yy';
  }

  onPickerTap(state: 'date' | 'week' | 'month' | 'year') {
    this.pickerState = state;
    this.selectedDate = null!;
  }

  onDateSelect(value: Date) {
    if (this.pickerState === 'week' && value instanceof Date) {
      const start = new Date(value);
      start.setHours(0, 0, 0, 0);

      const end = new Date(start);
      end.setDate(start.getDate() + 6);
      end.setHours(23, 59, 0, 0);

      setTimeout(() => {
        this.selectedDate = [start, end];
      });

      this.fromDate = this.formatDateLocal(new Date(start));
      this.toDate = this.formatDateLocal(new Date(end));
    }
  }


  onDatePicked() {
    if (!this.selectedDate) return;

    if (this.pickerState === 'date' && Array.isArray(this.selectedDate)) {
      const startDate = new Date(this.selectedDate[0]);
      startDate.setHours(0, 0, 0, 0);

      const endDate = new Date(this.selectedDate[1]);
      endDate.setHours(23, 59, 0, 0);

      this.fromDate = this.formatDateLocal(new Date(startDate));
      this.toDate = this.formatDateLocal(new Date(endDate));
    }

    else if (this.pickerState === 'week') {
      const base = Array.isArray(this.selectedDate) ? this.selectedDate[0] : this.selectedDate;
      if (base instanceof Date) {
        const start = new Date(base);
        start.setHours(0, 0, 0, 0);

        const end = Array.isArray(this.selectedDate) && this.selectedDate[1] instanceof Date
          ? new Date(this.selectedDate[1])
          : new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
        end.setHours(23, 59, 0, 0);

        this.selectedDate = [start, end];
        this.fromDate = this.formatDateLocal(new Date(start));
        this.toDate = this.formatDateLocal(new Date(end));
      }
    }

    else if (this.pickerState === 'month' && this.selectedDate instanceof Date) {
      const selected = this.selectedDate;
      const start = new Date(selected.getFullYear(), selected.getMonth(), 1, 0, 0, 0, 0);
      const end = new Date(selected.getFullYear(), selected.getMonth() + 1, 0, 23, 59, 0, 0);

      this.fromDate = this.formatDateLocal(new Date(start));
      this.toDate = this.formatDateLocal(new Date(end));
    }

    else if (this.pickerState === 'year' && this.selectedDate instanceof Date) {
      const selected = this.selectedDate;
      const start = new Date(selected.getFullYear(), 0, 1, 0, 0, 0, 0);
      const end = new Date(selected.getFullYear(), 11, 31, 23, 59, 0, 0);

      this.fromDate = this.formatDateLocal(new Date(start));
      this.toDate = this.formatDateLocal(new Date(end));
    }

    console.log("From:", this.fromDate, "To:", this.toDate);
  }

  formatDateLocal(date: Date): string {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    const dd = String(date.getDate()).padStart(2, '0');
    const hh = String(date.getHours()).padStart(2, '0');
    const min = String(date.getMinutes()).padStart(2, '0');
    const ss = String(date.getSeconds()).padStart(2, '0');
    return `${yyyy}-${mm}-${dd} ${hh}:${min}:${ss}`;
  }

  getWeekBounds(selected: Date): { sunday: string, saturday: string } {
    const selectedDate = new Date(selected);
    const dayOfWeek = selectedDate.getDay(); // 0 (Sun) to 6 (Sat)

    const sundayy = new Date(selectedDate);
    sundayy.setDate(selectedDate.getDate() - dayOfWeek);

    const saturdayy = new Date(sundayy);
    saturdayy.setDate(sundayy.getDate() + 6);
    const saturday = saturdayy.toISOString();
    const sunday = sundayy.toISOString();

    return { sunday, saturday };
  }

  onParamChange(event: Event, item: param) {
    const checked = (event.target as HTMLInputElement).checked;
    if (checked) {
      if (this.selectedParams.length < 4) {
        this.selectedParams.push(item);
      }
    } else {
      this.selectedParams = this.selectedParams.filter(p => p !== item);
    }
  }

  isChecked(item: param): boolean {
    return this.selectedParams.includes(item);

  }
  removeSelected(item: param) {
    this.selectedParams = this.selectedParams.filter(p => p !== item);
  }
  onParamSelection(value: string) {

    if (value === 'tap') {

      this.isSelectParams = true;
    } else if (value === 'back') {
      this.isSelectParams = false;
    }
  }
  onSelectSensor(name: string) {
    this.selectedSensor = name;
    this.isPolar = false;
    this.polarNumber = 0;
    this.isCurrentPolar = false;
    this.isPolarLoading = true;
    this.isLoadingCurrentPolar = true;
    // this.isLoad=true;

    console.log("selected sensor", this.selectedSensor);
    this.selectedParams = [];
    console.log(this.listparams);

    if (name === 'oceanography') {
      this.filteredparams = this.listparams.filter(item => item.name === 'oceanography');
    } else if (name === 'meteorology') {
      this.filteredparams = this.listparams.filter(item => item.name === 'meteorology');
    } else if (name === 'water_quality') {
      this.filteredparams = this.listparams.filter(item => item.name === 'water_quality');
    } else if (name === 'microflu') {
      this.filteredparams = this.listparams.filter(item => item.name === 'microflu');
    } else if (name === 'adcp') {
      this.filteredparams = this.listparams.filter(item =>
        item.name === 'oceanography' &&
        (item.param_name === 'current_speed' || item.param_name === 'current_direction')
      );
    }
    console.log("filterrd===", this.filteredparams)
    this.fetchSensor()
    this.onAssignDataForPolar()
    if (this.plotType === 'polar') {
      this.filteredparams = this.filteredparams.filter(item => item.param_name.includes('direction') || item.param_name.includes('speed') || item.param_name.includes('height'));
      this.updateAxisDropdownOptions();
    }

  }

  isMeteriology: boolean = true;
  ngOnInit(): void {
    this.http.get(`${environment.apiUrl}/getBin`).subscribe(
      (response: any) => {
        console.log("binsss", response)
        const list = Array.isArray(response) ? response : [];
        const seen = new Set<string>();
        this.Bins = list.filter((item: any) => {
          const key = `${item?.name ?? ''}|${item?.value ?? ''}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });
      }
    )
    this.isMeteriology = this.layout.sensors.includes('meteorology');
    this.polarNumber = 0;
    this.isCurrentPolar = false;
    this.isPolarLoading = true;
    this.isLoadingCurrentPolar = true;
    const startDate = new Date();
    startDate.setHours(0, 0, 0, 0);

    const endDate = new Date();
    endDate.setHours(23, 59, 0, 0);
    this.fromDate = this.formatDateLocal(new Date(startDate));
    this.toDate = this.formatDateLocal(new Date(endDate));

    this.selectedDate = [startDate, endDate];
    this.http.get(`${environment.apiUrl}/getStationConfig`).subscribe(
      (response: any) => {
        let abcd: any[] = [];
        abcd = response;
        this.ssstations = abcd.filter(item => item.status === 'active');

        console.log("stationsssss==============", this.ssstations);

        this.stations = this.ssstations.map(item => ({
          stationId: item.station_id,
          name: item.station_name
        }));
        console.log("station", this.stations);

        const targetStation = this.stations.find(s => s.name === 'M10' || s.stationId === 'M10')
          || (this.layout?.StationName ? this.stations.find(s => s.name === this.layout.StationName) : null)
          || this.stations[0];

        if (targetStation) {
          this.singleStation = targetStation.name;
          this.selectedStation = [targetStation.stationId];
        }

        const sstat = this.ssstations.filter(item => item.station_name === this.singleStation);
        if (sstat && sstat.length > 0 && sstat[0].sensors) {
          this.isMeteriology = sstat[0].sensors.includes('meteorology');
        }

        this.fetchSensors();
      },
      (error: any) => {
        console.log(error);
      }
    )
  }

  constructor(
    private http: HttpClient,
    private data: GlobalDataService,
    private reportService: ReportService,
    private toast: ToastrService,
    private layout: LayoutComponent
  ) { }


  onPlotSelect(event: DropdownChangeEvent): void {
    this.isLoad = true;
    this.isSingleLoad = true;
    this.isMultiLoading = true;

    setTimeout(() => {
      this.selectedPlot = event.value;

      this.isLoad = false;
      this.isSingleLoad = false;
      this.isMultiLoading = false;
    }, 100);
  }


  singleStationchange() {
    const selectedStationn = this.stations.filter(item => item.name == this.singleStation);
    const sstat = this.ssstations.filter(item => item.station_name === this.singleStation);
    if (sstat && sstat.length > 0 && sstat[0].sensors) {
      this.isMeteriology = sstat[0].sensors.includes('meteorology');
      if (!this.isMeteriology && this.selectedSensor === 'meteorology') {
        this.onSelectSensor('oceanography');
      }
    }
    console.log("changes station", this.ssstations, sstat, this.isMeteriology, this.selectedSensor);
    if (selectedStationn && selectedStationn.length > 0) {
      this.selectedStation = [selectedStationn[0].stationId];
    }
    this.fetchData();
  }

  fetchSensorData() {
    const id = this.stations.filter(item => item.name === this.singleStation)

    console.log("station id issss", id);
    if (!this.selectedDate) {
      this.toast.warning("please select date range")
    } else {
      this.fetchSensors()
      //  const toDate = '2025-04-01T23:59:00.000Z'
      //     const fromDate = '2025-04-01T00:00:42.000Z'
      //     const dates = {
      //       fromDate: fromDate,
      //       toDate: toDate
      //     }
      //     //console.log("selected Station ID===",  this.stations[0].stationId )
      //    const params = new HttpParams()
      //     .set('fromDate',fromDate)
      //     .set('toDate',toDate)
      //     .set('station_id', id[0].stationId);
      //     console.log("params", params);
      //     this.http.get(`${environment.apiUrl}/getSensorDataByDate`, {params} ).subscribe(
      //       (response: any) => {
      //         this.Buoy = response;
      //         //console.log("buoy",this.Buoy, this.filteredparams);
      //         this.buoyData = response
      //         if (this.buoyData.length < 0) {
      //           this.selectedparam = this.filteredparams[0].param_name
      //           this.selectedScactterX =  this.filteredparams[1].param_name;
      //           this.selectedScatterY =  this.filteredparams[2].param_name;
      //           this.selectedMultix1 =  this.filteredparams[1].param_name;
      //           this.selectedMultix2 =  this.filteredparams[2].param_name;
      //           //console.log("==============================================")
      //           this.selectedMultiStationParam = this.filteredparams[0].param_name
      //           //console.log("selected station param====",this.filteredparams, this.selectedMultiStationParam)
      //           //console.log("==============================================")
      //         this.isSingleLoad = true;
      //           this.isScatterLoading = true;
      //           this.isMultiLoading = true;
      //           setTimeout(() => {
      //             this.assignSingleAxis(this.selectedparam);
      //             this.assignScatterAxis(this.selectedScactterX, this.selectedScatterY)
      //             this.assignMultiAxis(this.selectedMultix1, this.selectedMultix2);

      //           }, 100);  
      //           this.fetchData()
      //         }
      //         },
      //         (error: any) => {
      //           console.log(error);
      //           }
      //     )
    }

  }

  fetchSensors() {
    this.listparams = [];
    this.isPolarLoading = true;
    this.filteredparams = [];
    this.selectedParams = [];
    this.selectedparam = '';
    this.selectedScactterX = '';
    this.selectedScatterY = '';
    this.selectedMultix1 = '';
    this.selectedMultix2 = '';
    this.selectedMultiStationParam = '';

    this.http.get(`${environment.apiUrl}/getSensorConfig`).subscribe(
      (response: any) => {
        //console.log(response);
        const rawList: any[] = response || [];
        this.listparams = rawList.filter((item: any) =>
          !item.param_name?.toLowerCase().includes('fourier') &&
          item.param_name?.toLowerCase() !== 'bt' &&
          !item.param_name?.toLowerCase().includes('bottom')
        );
        this.data.SensorConfigs = this.listparams as any;
        console.log("params", this.selectedSensor)
        this.filteredparams = this.listparams.filter(item => item.name === this.selectedSensor);
        console.log("filters", this.filteredparams);
        setTimeout(() => {
          this.selectedParams.push(
            {
              name: this.filteredparams[0].name,
              param_name: this.filteredparams[0].param_name
            }
          )
        }, 100)
        this.selectedparam = this.filteredparams[0]?.param_name ?? '';
        this.selectedScactterXDisplay = this.filteredparams[0]?.param_name ?? '';
        this.selectedScatterYDisplay =
          (this.filteredparams[2] && this.filteredparams[2].param_name !== this.selectedScactterXDisplay
            ? this.filteredparams[2]
            : this.filteredparams.find((p) => p.param_name !== this.selectedScactterXDisplay)
          )?.param_name ?? '';
        this.selectedMultix1Display =
          (this.filteredparams[1] || this.filteredparams[0])?.param_name ?? '';
        this.selectedMultix2Display =
          (this.filteredparams[2] && this.filteredparams[2].param_name !== this.selectedMultix1Display
            ? this.filteredparams[2]
            : this.filteredparams.find((p) => p.param_name !== this.selectedMultix1Display)
          )?.param_name ?? '';
        this.selectedMultiStationParam = this.filteredparams[0]?.param_name ?? '';
        this.updateAxisDropdownOptions();
        this.isSingleLoad = true;
        this.isScatterLoading = true;
        this.isMultiLoading = true;
        this.fetchData();
        // if(this.buoyData.length > 0){

        //console.log("step 1 reached")
        // }

        //console.log("paramets:", this.parametres)


        // this.isTest();
        this.isLoad = true;
        setTimeout(() => {
          this.numberr = this.selectedParams.length;
          console.log(this.numberr)
          const stringList: string[] = [];
          for (let index = 0; index < this.filteredparams.length; index++) {
            stringList.push(
              this.filteredparams[index].param_name
            )
          }

          const word1 = "_direction";
          const word2 = "_height";
          const word3 = "_speed";
          const excludedParam = "mean_wave_direction";


          // Find if any string contains either of the two words
          const matchedStrings = stringList.filter(str =>
            str.toLowerCase().includes(word1.toLowerCase()) ||
            str.toLowerCase().includes(word2.toLowerCase()) ||
            str.toLowerCase().includes(word3.toLowerCase()) && str !== excludedParam
          );
          const matchFound = stringList.some(str =>
            str.toLowerCase().includes(word1.toLowerCase()) ||
            str.toLowerCase().includes(word2.toLowerCase()) ||
            str.toLowerCase().includes(word3.toLowerCase())
          );

          console.log("match", matchedStrings);
          if (matchFound && matchedStrings.length > 2) {
            console.log(matchedStrings.length);
            // this.selectedParams = [];
            // for(let i=0; i<matchedStrings.length; i++){

            //   const filter = this.listparams.filter(item=> item.param_name === matchedStrings[i])
            //   this.selectedParams.push(
            //     filter[i]
            //   )
            //   // this.selectedParams = this.listparams.filter(item=> item.param_name === matchedStrings[1])
            // }
            // this.numberr = 2;
            this.isCurrentPolar = true;
            this.polarNumber = 2
            const val = matchedStrings[0];
            const val2 = matchedStrings[1];

            // const bin = this.changewithBinPolar()
            console.log("polarrr", matchedStrings)
            setTimeout(() => {
              this.isPolar = true;
              const val3 = matchedStrings[3].includes('current_speed') ? matchedStrings[3] : ''
              const val4 = matchedStrings[4].includes('current_direction') ? matchedStrings[4] : ''
              this.isPolarData(val, val2, val3, val4)
            }, 100);

          } else {

            this.isPolar = false;
            this.isCurrentPolar = false;
          }
          this.isLoad = false;
        }, 100);
        // return true;
      },
      (error) => {
        console.error(error);
        // return false;
      }
    )
  }


  onAssignDataForPolar() {
    setTimeout(() => {
      this.isPolarLoading = true
      console.log(this.numberr)
      const stringList: string[] = [];
      for (let index = 0; index < this.filteredparams.length; index++) {
        stringList.push(
          this.filteredparams[index].param_name
        )
      }
      const word1 = "_direction";
      const word2 = "_height";
      const word3 = "_speed";
      const excludedParam = "mean_wave_direction";

      // Find if any string contains either of the two words
      const matchedStrings = stringList.filter(str =>
        str.toLowerCase().includes(word1.toLowerCase()) ||
        str.toLowerCase().includes(word2.toLowerCase()) ||
        str.toLowerCase().includes(word3.toLowerCase()) && str !== excludedParam
      );
      const matchFound = stringList.some(str =>
        str.toLowerCase().includes(word1.toLowerCase()) ||
        str.toLowerCase().includes(word2.toLowerCase()) ||
        str.toLowerCase().includes(word3.toLowerCase())
      );

      console.log("match", matchedStrings);
      if (matchFound) {
        console.log(matchedStrings.length);
        // this.selectedParams = [];
        // for(let i=0; i<matchedStrings.length; i++){
        //   const filter = this.listparams.filter(item=> item.param_name === matchedStrings[i])
        //   this.selectedParams.push(
        //     filter[i]
        //   )
        // this.selectedParams = this.listparams.filter(item=> item.param_name === matchedStrings[1])
        // }
        // this.numberr = 2;
        if (matchedStrings.includes('current')) {
          this.isCurrentPolar = true;
          this.polarNumber = 2;
          this.isLoadingCurrentPolar = true;
          this.isPolarData(matchedStrings[0], matchedStrings[1], matchedStrings[3], matchedStrings[4])
        } else {
          this.polarNumber = 1
          this.isLoadingCurrentPolar = true;
          this.isPolarData(matchedStrings[0], matchedStrings[1])
        }

        const val = matchedStrings[0];
        const val2 = matchedStrings[1];

        // const bin = this.changewithBinPolar()
        console.log("polarrr", matchedStrings)
        setTimeout(() => {
          const val3 = matchedStrings[3].includes('current_speed') ? matchedStrings[3] : ''
          const val4 = matchedStrings[4].includes('current_direction') ? matchedStrings[4] : ''
          if (val3 && val4) {
            this.isPolar = true;
            this.isPolarData(val, val2, val3, val4)
          }
          // const val3 = matchedStrings[3].includes('current_speed')?matchedStrings[3]:''
          // const val4 =matchedStrings[4].includes('current_direction')?matchedStrings[4]:''
        }, 100);
      } else {
        this.isPolar = false;
        this.isCurrentPolar = false;
      }
      this.isLoad = false;
    }, 100);
  }

  // new v2 for all design and ploting

  // variables
  plotType: string = 'line';

  changePlot(val: string) {
    this.plotType = val;
  }

  // v3 code
  // ngOnInit(): void {
  // }

  // constructor(private http:HttpClient){
  // }

  changesingle() {
    this.selectedBin = '';
    this.singleAxis = []
    //console.log(this.selectedparam)
    if (this.selectedparam.includes('current')) {
      this.isCurrent = true;
      this.isSingledirection = true;
      this.selectedBin = this.Bins[0].name;
      // this.isSingleLoad = true;
      this.changewithBin()
    }
    // else if (this.selectedparam.includes('heading')) {
    //   this.isSingledirection = true;
    //   setTimeout(() => {
    //     this.assignSingleAxis(this.selectedparam);
    //   }, 100);
    // }
    else {
      this.isCurrent = false;
      this.isSingleLoad = true;
      setTimeout(() => {
        this.assignSingleAxis(this.selectedparam);
      }, 100);
    }
  }

  onParam(value: string) {
    // Force re-triggering of changesingle() even if the same value is selected again
    this.selectedparam = ''; // temporary reset
    setTimeout(() => {
      this.selectedparam = value;
      this.changesingle(); // manually call your function
    });
  }



  MultiViewData: singleAxis[][] = [];
  // MultiViewData2:singleAxis[] = [];
  // MultiViewData3:singleAxis[] = [];
  // MultiViewData4:singleAxis[] = [];
  // MultiViewData5:singleAxis[] = [];


  changetiMultiView() {
    this.isSingleView = true;
    setTimeout(() => {
      this.assignMultiViewAxis()
    }, 100);
  }



  assignMultiViewAxis() {
    this.MultiViewData = []; // Reset

    for (let s = 0; s < this.selectedStation.length; s++) {
      const stationName = this.selectedStation[s];
      const stationData: singleAxis[] = [];

      for (let i = 0; i < this.buoyData.length; i++) {
        stationData.push({
          name: stationName,
          value: this.buoyData[i][stationName],
          DateTime: this.buoyData[i].datetime
        });
      }

      this.MultiViewData.push(stationData);
    }

    this.isSingleLoad = false;
    //console.log("MultiViewData:", this.MultiViewData);
  }



  changewithBin() {

    console.log(this.selectedBin);
    switch (this.selectedBin) {
      case 'profile1':
        this.selectedparam = this.selectedparam.includes('speed') ? 'current_speed_bin_1' : 'current_direction_bin_1';
        this.isSingleLoad = true;
        setTimeout(() => {

          this.assignSingleAxis(this.selectedparam);

        }, 100);
        break;
      case 'profile2':
        this.selectedparam = this.selectedparam.includes('speed') ? 'current_speed_bin_2' : 'current_direction_bin_2';
        this.isSingleLoad = true;
        setTimeout(() => {
          this.assignSingleAxis(this.selectedparam);
        }, 100);
        break;
      case 'profile3':
        this.selectedparam = this.selectedparam.includes('speed') ? 'current_speed_bin_3' : 'current_direction_bin_3';
        this.isSingleLoad = true;
        setTimeout(() => {
          this.assignSingleAxis(this.selectedparam);
        }, 100);
        break;
      case 'profile4':
        this.selectedparam = this.selectedparam.includes('speed') ? 'current_speed_bin_4' : 'current_direction_bin_4';
        this.isSingleLoad = true;
        setTimeout(() => {
          this.assignSingleAxis(this.selectedparam);
        }, 100);
        break;
      case 'profile5':
        this.selectedparam = this.selectedparam.includes('speed') ? 'cell_5_speed' : 'cell_5_dir';
        this.isSingleLoad = true;
        setTimeout(() => {
          this.assignSingleAxis(this.selectedparam);
        }, 100);
        break;
      default:
        break;
    }
    console.log("param", this.selectedparam)
  }
  changewithBinCompare(val: string) {
    if (!this.selectedMultiStationParam) return;

    const param = this.selectedMultiStationParam.toLowerCase();
    const isSpeed = param.includes('speed');
    let newParam = '';

    switch (this.selectedBin) {
      case 'profile1':
        newParam = isSpeed ? 'current_speed_bin_1' : 'current_direction_bin_1';
        break;
      case 'profile2':
        newParam = isSpeed ? 'current_speed_bin_2' : 'current_direction_bin_2';
        break;
      case 'profile3':
        newParam = isSpeed ? 'current_speed_bin_3' : 'current_direction_bin_3';
        break;
      case 'profile4':
        newParam = isSpeed ? 'current_speed_bin_4' : 'current_direction_bin_4';
        break;
      case 'profile5':
        newParam = isSpeed ? 'cell_5_speed' : 'cell_5_dir';
        break;
      default:
        console.warn("Unknown bin selected:", this.selectedBin);
        return;
    }

    this.selectedMultiStationParam = newParam;
    this.isLoad = true;
    if (val === 'html') {
      setTimeout(() => {
        this.changetiMultiStationView(''); // re-fetch comparison data
      }, 100);
    }
  }


  changeScatterOne() {
    this.scatterAxis = []
    this.isScatterLoading = true;
    setTimeout(() => {
      this.assignScatterAxis(this.selectedScactterX, this.selectedScatterY);
    }, 100);
  }

  private normalizeParamName(value: string | null | undefined): string {
    return String(value ?? '').trim().toLowerCase();
  }

  private filterOutParam(excludedParam: string): any[] {
    const excluded = this.normalizeParamName(excludedParam);
    if (!excluded) {
      return [...(this.filteredparams || [])];
    }
    return (this.filteredparams || []).filter(
      (p) => this.normalizeParamName(p?.param_name) !== excluded
    );
  }

  updateAxisDropdownOptions(): void {
    this.filteredMultix1Params = this.filterOutParam(this.selectedMultix2Display);
    this.filteredMultix2Params = this.filterOutParam(this.selectedMultix1Display);
    this.filteredScatterXParams = this.filterOutParam(this.selectedScatterYDisplay);
    this.filteredScatterYParams = this.filterOutParam(this.selectedScactterXDisplay);
  }

  getFilteredParamsForMultix1(): any[] {
    return this.filteredMultix1Params;
  }

  getFilteredParamsForMultix2(): any[] {
    return this.filteredMultix2Params;
  }

  changetiMulOne() {
    this.updateAxisDropdownOptions();
    this.multiAxis = [];
    this.isMultiLoading = true;

    const y1 = this.selectedMultix1Display || '';
    const y2 = this.selectedMultix2Display || '';

    const isSpeed = (param: string) => param.includes('current_speed');
    const isDirection = (param: string) => param.includes('current_direction');
    this.selectedBin_multiy1 = this.Bins?.[0]?.name || '';
    this.selectedBin_multiy2 = this.Bins?.[0]?.name || '';
    this.isMultiy1_current = isSpeed(y1) || isDirection(y1);
    this.isMultiy2_current = isSpeed(y2) || isDirection(y2);

    // If current params, calculate actual values based on bin
    if (this.isMultiy1_current && this.selectedBin_multiy1) {
      this.selectedMultix1Actual = this.getBinParam(y1, this.selectedBin_multiy1);
    } else {
      this.selectedMultix1Actual = this.selectedMultix1Display;
    }

    if (this.isMultiy2_current && this.selectedBin_multiy2) {
      this.selectedMultix2Actual = this.getBinParam(y2, this.selectedBin_multiy2);
    } else {
      this.selectedMultix2Actual = this.selectedMultix2Display;
    }

    // Assign final axis
    setTimeout(() => {
      this.assignMultiAxis(this.selectedMultix1Actual, this.selectedMultix2Actual);
    }, 100);
  }
  updateBinParam(axis: 'y1' | 'y2') {
    this.isMultiLoading = true;
    if (axis === 'y1') {
      this.selectedMultix1Actual = this.getBinParam(this.selectedMultix1Display, this.selectedBin_multiy1);
    } else {
      this.selectedMultix2Actual = this.getBinParam(this.selectedMultix2Display, this.selectedBin_multiy2);
    }

    setTimeout(() => {
      this.assignMultiAxis(this.selectedMultix1Actual, this.selectedMultix2Actual);
    }, 100);
  }
  getBinParam(param: string, bin: string): string {
    const binNumber = bin.replace('profile', '');
    if (param.includes('speed')) {
      return bin === 'profile5' ? 'cell_5_speed' : `current_speed_bin_${binNumber}`;
    } else if (param.includes('direction')) {
      return bin === 'profile5' ? 'cell_5_dir' : `current_direction_bin_${binNumber}`;
    }
    return param; // fallback
  }



  fetchData() {
    //console.log("selected station ID", this.singleStation)
    const filter = this.stations.filter(item => item.name.includes(this.singleStation));
    const sstat = this.ssstations.filter(item => item.station_name === this.singleStation)
    console.log("is met", sstat, this.singleStation, this.ssstations)
    this.isMeteriology = sstat[0].sensors.includes('meteorology');
    //console.log("filter ====== ", filter[0].stationId)
    const toDate = this.fromDate
    const fromDate = this.toDate
    const params = new HttpParams()
      .set('fromDate', this.fromDate)
      .set('toDate', this.toDate)
      .set('station_id', filter[0].stationId);
    this.http.get(`${environment.apiUrl}/getSensorDataByDate`, { params }).subscribe(
      (data: any) => {
        console.log("buoys data === ", data);
        this.buoyData = data
        this.fetchSensor();
      }
      ,
      (error) => {
        console.error('Error fetching sensor data', error);
        // alert('Failed to fetch sensor data. Please try again later.');
      }
    )
  }

  fetchSensor() {
    // this.http.get(`${environment.apiUrl}/getSensorConfig`).subscribe(
    //   (response:any)=>{
    //     console.log("sensor",response)
    //     this.sensorData = response
    // for (let index = 0; index < this.sensorData.length; index++) {
    //   this.parametres.push(
    //     response[index].param_name
    //   )

    // }
    this.selectedparam = this.filteredparams[0]?.param_name ?? '';

    this.selectedScactterXDisplay = this.filteredparams[0]?.param_name ?? '';
    this.selectedScatterYDisplay =
      (this.filteredparams[2] && this.filteredparams[2].param_name !== this.selectedScactterXDisplay
        ? this.filteredparams[2]
        : this.filteredparams.find((p) => p.param_name !== this.selectedScactterXDisplay)
      )?.param_name ?? '';

    this.selectedMultix1Display =
      (this.filteredparams[1] || this.filteredparams[0])?.param_name ?? '';
    this.selectedMultix2Display =
      (this.filteredparams[2] && this.filteredparams[2].param_name !== this.selectedMultix1Display
        ? this.filteredparams[2]
        : this.filteredparams.find((p) => p.param_name !== this.selectedMultix1Display)
      )?.param_name ?? '';

    this.selectedMultiStationParam = this.filteredparams[0]?.param_name ?? '';
    this.updateAxisDropdownOptions();
    const for_polar = this.filteredparams.filter(item => item.param_name.includes('_speed') && item.param_name.includes('_direction'))
    //console.log("for polar,",this.filteredparams, for_polar)
    ////console.log(this.selectedScactterX, this.selectedScatterY)
    this.isSingleLoad = true;
    this.isScatterLoading = true;
    this.isSingledirection = true;
    this.isMultiLoading = true;
    setTimeout(() => {

      this.assignSingleAxis(this.selectedparam);
      this.assignScatterAxis(this.selectedScactterXDisplay, this.selectedScatterYDisplay)
      this.assignMultiAxis(this.selectedMultix1Display, this.selectedMultix2Display)
      // this.isPolar()
      this.onAssignDataForPolar()
    }, 100);
    // console.log("paramets:", this.parametres)
    //   },
    //   (error)=>{
    //     console.error('Error fetching station configuration', error);
    //   }
    // )
  }

  assignSingleAxis(val: string) {

    this.singleAxis = []
    // this.fetchData()
    for (let index = 0; index < this.buoyData.length; index++) {
      this.singleAxis.push({
        name: val,
        value: this.buoyData[index][val.toLowerCase()],
        DateTime: this.buoyData[index].datetime
      })
      console.log("single val", this.singleAxis[index].value)
    }
    console.log("single", this.singleAxis)
    this.isSingleLoad = false;
    if (this.selectedparam.includes('direction') || this.selectedparam.includes('heading')) {

      this.isSingledirection = true,
        this.isSingleLoad = false
    }
    if (this.selectedparam.includes('current_speed')) {
      this.selectedparam = 'current_speed'
    } else if (this.selectedparam.includes('current_direction')) {
      this.selectedparam = 'current_direction'
    }
  }

  isPolarData(val: string, val2: string, val3?: string, val4?: string) {
    this.PolarAxis = [];
    this.PolarAxis2 = [];
    this.isLoadingCurrentPolar = true;
    this.isPolarLoading = true;

    console.log("polar values", val, val2, val3, val4)
    for (let index = 0; index < this.buoyData.length; index++) {
      this.PolarAxis.push({
        name: val,
        speed: this.buoyData[index][val.toLowerCase()],
        direction: this.buoyData[index][val2.toLowerCase()]
      })
      //  console.log("single val",this.singleAxis[index].value)
    }
    if (val3 && val4) {
      const speed = this.changewithBinPolar(this.selectedBinPolar)
      console.log("current ", speed)
      this.isCurrentPolar = true;

      for (let index = 0; index < this.buoyData.length; index++) {
        this.PolarAxis2.push({
          name: val3 ?? 'current',
          speed: this.buoyData[index][speed[0].toLowerCase()],
          direction: this.buoyData[index][speed[1].toLowerCase()]
        })

      }
      console.log("Polar val", this.buoyData[0][speed[0].toLowerCase()])
      this.isLoadingCurrentPolar = false;
    }
    console.log("polar 1", this.PolarAxis,);
    console.log("polar 2", this.PolarAxis2);
    this.isPolar = true;
    this.isPolarLoading = false;
    //  this.isLoadingCurrentPolar = false;
  }


  assignScatterAxis(valx: string, valy: string) {
    this.scatterAxis = []
    console.log(valx, valy);
    for (let index = 0; index < this.buoyData.length; index++) {
      this.scatterAxis.push({
        name1: valx,
        name2: valy,
        value1: this.buoyData[index][valx.toLowerCase()],
        value2: this.buoyData[index][valy.toLowerCase()],
        // DateTime:this.buoyData[index].datetime
      })
      //  console.log(this.scatterAxis[0]); 
    }
    console.log("Scatter", this.scatterAxis)
    this.isScatterLoading = false;
  }


  assignMultiAxis(valx: string, valy: string) {
    this.multiAxis = []
    console.log(valx, valy);
    for (let index = 0; index < this.buoyData.length; index++) {

      this.multiAxis.push({
        name1: valx,
        name2: valy,
        value1: this.buoyData[index][valx],
        value2: this.buoyData[index][valy],
        timestamps: this.buoyData[index].datetime
        // DateTime:this.buoyData[index].datetime
      })

    }

    console.log("Scatter", this.multiAxis)
    if (this.selectedMultix1.includes('current_speed')) {
      this.selectedMultix1 = 'current_speed'
    } else if (this.selectedMultix1.includes('current_direction')) {
      this.selectedMultix1 = 'current_direction'
    } else if (this.selectedMultix2.includes('current_speed')) {
      this.selectedMultix2 = 'current_speed'
    } else if (this.selectedMultix2.includes('current_direction')) {
      this.selectedMultix2 = 'current_direction'
    }
    this.isMultiLoading = false;


  }



  selectedBinPolar: string = 'profile1';
  isCurrentPolar: boolean = false;
  polarNumber: number = 0;

  changePOlarCurrentBin() {
    setTimeout(() => {
      const resutl = this.changewithBinPolar(this.selectedBinPolar);
      this.isPolarData_current(resutl[0], resutl[1])
    }, 100);
  }

  changewithBinPolar(val: string): string[] {
    switch (val) {
      case 'profile1':
        return ['current_speed_bin_1', 'current_direction_bin_1'];
        break;
      case 'profile2':
        return ['current_speed_bin_2', 'current_direction_bin_2'];
        break;
      case 'profile3':
        return ['current_speed_bin_3', 'current_direction_bin_3'];
        break;
      case 'profile4':
        return ['current_speed_bin_4', 'current_direction_bin_4'];
        break;
      case 'profile5':
        return ['current_speed_bin_5', 'current_direction_bin_5'];
        break;
      default:
        return ['', '']
        break;
    }
  }
  isLoadingCurrentPolar: boolean = false;
  isPolarData_current(val: string, val2: string) {
    this.isLoadingCurrentPolar = true;

    this.PolarAxis = [];
    for (let index = 0; index < this.buoyData.length; index++) {
      this.PolarAxis.push({
        name: val,
        speed: this.buoyData[index][val.toLowerCase()],
        direction: this.buoyData[index][val2.toLowerCase()]
      })
      //  console.log("single val",this.singleAxis[index].value)
    }

    console.log("poalr", this.PolarAxis)
    setTimeout(() => {
      this.isPolar = true;
      this.isLoadingCurrentPolar = false;
    }, 100);
  }




  selectedScactterXDisplay: string = '';
  selectedScatterYDisplay: string = '';
  selectedScactterXActual: string = '';
  selectedScatterYActual: string = '';

  isScatterXCurrent: boolean = false;
  isScatterYCurrent: boolean = false;

  selectedBinScatterX: string = '';
  selectedBinScatterY: string = '';


  get filteredXParams(): any[] {
    return this.filteredScatterXParams;
  }

  getFilteredScatterYParams(): any[] {
    return this.filteredScatterYParams;
  }


  onScatterChange() {
    this.updateAxisDropdownOptions();
    this.scatterAxis = [];
    this.isScatterLoading = true;

    const isSpeed = (param: string) => param.includes('current_speed');
    const isDirection = (param: string) => param.includes('current_direction');

    const x = this.selectedScactterXDisplay || '';
    const y = this.selectedScatterYDisplay || '';
    this.selectedBinScatterX = this.Bins?.[0]?.name || '';
    this.selectedBinScatterY = this.Bins?.[0]?.name || '';
    console.log(this.selectedBinScatterX, this.selectedBinScatterY);
    this.isScatterXCurrent = isSpeed(x) || isDirection(x);
    this.isScatterYCurrent = isSpeed(y) || isDirection(y);

    // Assign actual values
    this.selectedScactterXActual = this.isScatterXCurrent && this.selectedBinScatterX
      ? this.getBinParam(x, this.selectedBinScatterX)
      : x;

    this.selectedScatterYActual = this.isScatterYCurrent && this.selectedBinScatterY
      ? this.getBinParam(y, this.selectedBinScatterY)
      : y;

    // Delay for smooth update
    setTimeout(() => {
      this.assignScatterAxis(this.selectedScactterXActual, this.selectedScatterYActual);
    }, 100);
  }

  updateScatterBin(axis: 'x' | 'y') {
    this.isScatterLoading = true;
    if (axis === 'x') {
      this.selectedScactterXActual = this.getBinParam(this.selectedScactterXDisplay, this.selectedBinScatterX);
    } else {
      this.selectedScatterYActual = this.getBinParam(this.selectedScatterYDisplay, this.selectedBinScatterY);
    }

    setTimeout(() => {
      this.assignScatterAxis(this.selectedScactterXActual, this.selectedScatterYActual);
    }, 100);
  }



}
