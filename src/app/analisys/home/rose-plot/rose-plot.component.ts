import { AfterViewInit, Component, ElementRef, Input, OnDestroy, OnInit } from '@angular/core';
import { PlotlyModule } from 'angular-plotly.js';
import * as PlotlyJS from 'plotly.js-dist-min';
import { PolarAxis } from '../home.component';

interface PolarObservation {
  speed: number;
  direction: number;
  binIndex: number;
  binCenter: number;
  binStart: number;
  binEnd: number;
}

PlotlyModule.plotlyjs = PlotlyJS;
@Component({
  selector: 'app-rose-plot',
  imports: [PlotlyModule],
  standalone:true,
  templateUrl: './rose-plot.component.html',
  styleUrl: './rose-plot.component.css'
})

export class RosePlotComponent implements OnInit, AfterViewInit, OnDestroy {
  @Input() polarAxis:PolarAxis[] = []
  public graph:any;
  @Input() id!:string;
  title!:string;
  V_WIND:number[] = [];
  DIR_WIND:number[] = [];
  private readonly BIN_SIZE = 10;
  private readonly BIN_COUNT = 36;
  private resizeObserver?: ResizeObserver;

  constructor(private el: ElementRef<HTMLElement>) {}

  ngAfterViewInit(): void {
    if (typeof ResizeObserver !== 'undefined') {
      this.resizeObserver = new ResizeObserver(() => {
        const plotEl = this.el.nativeElement.querySelector('.js-plotly-plot') as HTMLElement | null;
        if (plotEl && (plotEl as any).data) {
          PlotlyJS.Plots.resize(plotEl);
        }
      });
      this.resizeObserver.observe(this.el.nativeElement);
    }
  }

  ngOnDestroy(): void {
    this.resizeObserver?.disconnect();
  }

  ngOnInit(): void {
    console.log("inside polar",this.polarAxis)
    this.V_WIND = [];
    this.DIR_WIND = [];
    const firstName = this.polarAxis?.[0]?.name?.toLowerCase() ?? '';
    this.title = firstName.includes('wave')
      ? 'Wave'
      : firstName.includes('current')
      ? 'Current'
      : firstName.includes('wind')
      ? 'Wind'
      : 'Polar';
    this.setChart();
  }
// 'Viridis'
// 'Plasma'
// 'Inferno'
// 'Magma'
// 'Cividis'
// 'Blues'
// 'Greens'
// 'Greys'
// 'Oranges'
// 'Purples'
// 'Reds'
// 'Turbo'         // vivid & smooth gradient

  setChart() {
    const observations: PolarObservation[] = [];
    const binCounts = new Array<number>(this.BIN_COUNT).fill(0);

    for (let index = 0; index < this.polarAxis.length; index++) {
      const speed = parseFloat(this.polarAxis[index].speed);
      const rawDirection = parseFloat(this.polarAxis[index].direction);
      if (!isNaN(speed) && !isNaN(rawDirection) && isFinite(speed) && isFinite(rawDirection)) {
        const direction = ((rawDirection % 360) + 360) % 360;
        const binIndex = Math.min(Math.floor(direction / this.BIN_SIZE), this.BIN_COUNT - 1);
        const binStart = binIndex * this.BIN_SIZE;
        const binEnd = binStart + this.BIN_SIZE;
        const binCenter = binStart + this.BIN_SIZE / 2;

        binCounts[binIndex]++;
        observations.push({
          speed,
          direction,
          binIndex,
          binCenter,
          binStart,
          binEnd
        });
      }
    }

    const total = observations.length;

    // Sort descending by speed so with barmode: 'overlay' shorter raw bars render in front of taller ones
    observations.sort((a, b) => b.speed - a.speed);

    this.V_WIND = observations.map(o => o.speed);
    this.DIR_WIND = observations.map(o => o.binCenter);
    const customData = observations.map(o => {
      const count = binCounts[o.binIndex];
      const percentage = total > 0 ? (count / total) * 100 : 0;
      return [o.direction, o.binStart, o.binEnd, percentage, count, total];
    });

    const minSpeed = this.V_WIND.length > 0 ? Math.min(...this.V_WIND) : 0;
    const maxSpeed = this.V_WIND.length > 0 ? Math.max(...this.V_WIND) : 1;
    const colorMin = maxSpeed > minSpeed ? minSpeed : 0;
    const colorMax = maxSpeed > minSpeed ? maxSpeed : (maxSpeed > 0 ? maxSpeed : 1);
    const tickVals = Array.from({ length: this.BIN_COUNT }, (_, i) => i * this.BIN_SIZE);
    const tickText = Array.from({ length: this.BIN_COUNT }, (_, i) => (i % 3 === 0 ? `${i * this.BIN_SIZE}°` : ''));

    this.graph = {
      data: [
        {
          type: 'barpolar',
          r: this.V_WIND,
          theta: this.DIR_WIND,
          width: Array(this.V_WIND.length).fill(this.BIN_SIZE),
          customdata: customData,
          marker: {
            color: this.V_WIND,
            cauto: false,
            cmin: colorMin,
            cmax: colorMax,
            colorscale: [
              [0, '#1e3a8a'],
              [0.16, '#0284c7'],
              [0.32, '#06b6d4'],
              [0.48, '#10b981'],
              [0.64, '#eab308'],
              [0.78, '#f97316'],
              [0.9, '#ef4444'],
              [1, '#b91c1c']
            ],
            opacity: 0.85,
            line: {
              color: 'rgba(255, 255, 255, 0.35)',
              width: 0.5
            },
            colorbar: {
              title: `${this.title} Speed`,
              x: 1.1
            }
          },
          name: `${this.title} Observations`,
          hovertemplate:
            'Direction: %{customdata[0]:.1f}°<br>' +
            'Sector: %{customdata[1]}°–%{customdata[2]}°<br>' +
            'Speed: %{r:.2f} m/s<br>' +
            'Percentage: %{customdata[3]:.2f}% (%{customdata[4]}/%{customdata[5]})' +
            '<extra></extra>'
        }
      ],
      layout: {
        autosize: true,
        responsive: true,
        barmode: 'overlay',
        title: {
          text: this.title,
          font: {
            family: 'Arial, sans-serif',
            size: 20,
            weight:'bold',
            color: '#4b4b4b'
          },
          x: 1.2,
          xanchor: 'right',
          y:3,
          yanchor: 'bottom'
        },
        polar: {
          radialaxis: {
            visible: true,
            range: [0, maxSpeed > 0 ? maxSpeed * 1.2 : 1]
          },
          angularaxis: {
            rotation: 90,
            direction: 'clockwise',
            tickmode: 'array',
            tickvals: tickVals,
            ticktext: tickText
          }
        },
        showlegend: false
      },
      config: {
        responsive: true
      }
    };
  }
}
