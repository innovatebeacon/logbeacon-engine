import { useMemo, useRef, MouseEvent as ReactMouseEvent } from 'react';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  TimeScale
} from 'chart.js';
import { Bar } from 'react-chartjs-2';
import 'chartjs-adapter-date-fns';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../db';
import { differenceInHours, format, startOfMinute, startOfHour, startOfDay, isValid, addMinutes, addHours, addDays } from 'date-fns';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  TimeScale
);

interface AggregatedData {
  timeLabel: string;
  timestamp: number;
  bucketType: 'minute' | 'hour' | 'day';
  status2xx: number;
  status3xx: number;
  status4xx: number;
  status5xx: number;
}

interface TimelineChartProps {
  onFilterTime: (start: number, end: number) => void;
}

export function TimelineChart({ onFilterTime }: TimelineChartProps) {
  const chartRef = useRef<any>(null);
  
  // Use a fast limit or specific time-series index if needed, but for the chart we might need all data.
  // Wait, if the main log table filters, should the chart show the filtered data or all data?
  // Usually, the chart shows all data and acts as a master filter.
  // Let's keep it to all logs for the overview map.
  const logs = useLiveQuery(() => db.logs.toArray(), []);
  
  const { chartData, sortedBuckets } = useMemo(() => {
    if (!logs || logs.length === 0) return { chartData: null, sortedBuckets: [] };

    const parsedLogs = logs.map(log => {
      let parsedDate = new Date(log.timestamp);
      if (!isValid(parsedDate)) {
          const cleaned = log.timestamp.replace(':', ' ');
          parsedDate = new Date(cleaned);
      }
      return { ...log, parsedDate };
    }).filter(log => isValid(log.parsedDate));

    if (parsedLogs.length === 0) return { chartData: null, sortedBuckets: [] };

    const minDate = new Date(parsedLogs.reduce((min, l) => Math.min(min, l.parsedDate.getTime()), Infinity));
    const maxDate = new Date(parsedLogs.reduce((max, l) => Math.max(max, l.parsedDate.getTime()), -Infinity));
    
    const hoursDiff = differenceInHours(maxDate, minDate);
    
    let bucketFn: (date: Date) => Date;
    let formatStr: string;
    let bucketType: 'minute' | 'hour' | 'day';
    
    if (hoursDiff < 1) {
      bucketFn = startOfMinute;
      formatStr = 'HH:mm';
      bucketType = 'minute';
    } else if (hoursDiff <= 24) {
      bucketFn = startOfHour;
      formatStr = 'MMM dd, HH:mm';
      bucketType = 'hour';
    } else {
      bucketFn = startOfDay;
      formatStr = 'MMM dd, yyyy';
      bucketType = 'day';
    }

    const aggregated = new Map<number, AggregatedData>();

    parsedLogs.forEach(log => {
      const bucketDate = bucketFn(log.parsedDate);
      const bucketTime = bucketDate.getTime();
      
      if (!aggregated.has(bucketTime)) {
        aggregated.set(bucketTime, {
          timeLabel: format(bucketDate, formatStr),
          timestamp: bucketTime,
          bucketType,
          status2xx: 0,
          status3xx: 0,
          status4xx: 0,
          status5xx: 0,
        });
      }

      const bucket = aggregated.get(bucketTime)!;
      if (log.status >= 200 && log.status < 300) bucket.status2xx++;
      else if (log.status >= 300 && log.status < 400) bucket.status3xx++;
      else if (log.status >= 400 && log.status < 500) bucket.status4xx++;
      else if (log.status >= 500 && log.status < 600) bucket.status5xx++;
    });

    const sorted = Array.from(aggregated.values()).sort((a, b) => a.timestamp - b.timestamp);

    const data = {
      labels: sorted.map(b => b.timeLabel),
      datasets: [
        {
          label: '2xx Success',
          data: sorted.map(b => b.status2xx),
          backgroundColor: 'rgba(34, 197, 94, 0.8)',
          stack: 'Stack 0',
        },
        {
          label: '3xx Redirection',
          data: sorted.map(b => b.status3xx),
          backgroundColor: 'rgba(59, 130, 246, 0.8)',
          stack: 'Stack 0',
        },
        {
          label: '4xx Client Error',
          data: sorted.map(b => b.status4xx),
          backgroundColor: 'rgba(234, 179, 8, 0.8)',
          stack: 'Stack 0',
        },
        {
          label: '5xx Server Error',
          data: sorted.map(b => b.status5xx),
          backgroundColor: 'rgba(239, 68, 68, 0.8)',
          stack: 'Stack 0',
        },
      ],
    };

    return { chartData: data, sortedBuckets: sorted };
  }, [logs]);

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    interaction: {
      mode: 'index' as const,
      intersect: false,
    },
    plugins: {
      title: {
        display: true,
        text: 'HTTP Response Codes Timeline',
        color: 'rgba(241, 245, 249, 0.9)',
      },
      legend: {
        labels: {
          color: 'rgba(241, 245, 249, 0.9)',
        }
      }
    },
    scales: {
      x: {
        stacked: true,
        ticks: { color: 'rgba(148, 163, 184, 0.9)' },
        grid: { color: 'rgba(51, 65, 85, 0.5)' }
      },
      y: {
        stacked: true,
        ticks: { color: 'rgba(148, 163, 184, 0.9)' },
        grid: { color: 'rgba(51, 65, 85, 0.5)' }
      },
    },
  };

  const handleChartClick = (event: ReactMouseEvent<HTMLCanvasElement>) => {
    if (!chartRef.current) return;
    
    // Extract elements at the click position
    const elements = chartRef.current.getElementsAtEventForMode(
      event.nativeEvent,
      'index',
      { intersect: true },
      false
    );
    
    if (elements.length > 0) {
      const dataIndex = elements[0].index;
      const bucket = sortedBuckets[dataIndex];
      
      if (bucket) {
        const start = bucket.timestamp;
        let endDate = new Date(start);
        
        if (bucket.bucketType === 'minute') {
          endDate = addMinutes(endDate, 1);
        } else if (bucket.bucketType === 'hour') {
          endDate = addHours(endDate, 1);
        } else {
          endDate = addDays(endDate, 1);
        }
        
        onFilterTime(start, endDate.getTime());
      }
    }
  };

  if (!chartData) {
    return <div className="flex items-center justify-center h-full text-slate-500 cursor-default">No data available for visualization</div>;
  }

  return (
    <div className="w-full h-64 p-4 bg-slate-900 rounded-lg border border-slate-800 shadow-xl relative group">
      <div className="absolute inset-0 z-10 pointer-events-none rounded-lg ring-inset group-hover:ring-1 group-hover:ring-blue-500/20 transition-all"></div>
      <Bar 
        ref={chartRef}
        options={options} 
        data={chartData} 
        onClick={handleChartClick}
        className="cursor-pointer"
      />
    </div>
  );
}
