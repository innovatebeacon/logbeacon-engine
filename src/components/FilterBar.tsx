import { useState, useEffect } from 'react';
import { Search, X, Filter } from 'lucide-react';

interface FilterBarProps {
  onSearchChange: (query: string) => void;
  onStatusToggle: (statusRange: string) => void;
  activeStatuses: string[];
  timeClusterFilter: { start: number; end: number } | null;
  onClearTimeFilter: () => void;
}

export function FilterBar({
  onSearchChange,
  onStatusToggle,
  activeStatuses,
  timeClusterFilter,
  onClearTimeFilter
}: FilterBarProps) {
  const [inputValue, setInputValue] = useState('');

  // Debounce the input for search
  useEffect(() => {
    const handler = setTimeout(() => {
      onSearchChange(inputValue);
    }, 300);

    return () => {
      clearTimeout(handler);
    };
  }, [inputValue, onSearchChange]);

  const statusRanges = [
    { label: '2xx', value: '2xx', color: 'bg-green-500/10 text-green-400 border-green-500/20 hover:bg-green-500/20' },
    { label: '3xx', value: '3xx', color: 'bg-blue-500/10 text-blue-400 border-blue-500/20 hover:bg-blue-500/20' },
    { label: '4xx', value: '4xx', color: 'bg-yellow-500/10 text-yellow-400 border-yellow-500/20 hover:bg-yellow-500/20' },
    { label: '5xx', value: '5xx', color: 'bg-red-500/10 text-red-400 border-red-500/20 hover:bg-red-500/20' }
  ];

  return (
    <div className="flex flex-wrap items-center gap-4 bg-slate-900/50 p-4 border-b border-slate-800">
      <div className="relative flex-1 min-w-[250px] max-w-md">
        <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
          <Search className="h-4 w-4 text-slate-500" />
        </div>
        <input
          type="text"
          value={inputValue}
          onChange={(e) => setInputValue(e.target.value)}
          placeholder="Search path, message, IP..."
          className="block w-full pl-10 pr-10 py-2 border border-slate-700 rounded-md leading-5 bg-slate-950 text-slate-300 placeholder-slate-500 focus:outline-none focus:ring-1 focus:ring-blue-500 focus:border-blue-500 sm:text-sm transition-colors"
        />
        {inputValue && (
          <button
            onClick={() => setInputValue('')}
            className="absolute inset-y-0 right-0 pr-3 flex items-center text-slate-500 hover:text-slate-300 transition-colors"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="flex items-center gap-2 border-l border-slate-700 pl-4">
        <Filter className="w-4 h-4 text-slate-500 mr-1" />
        {statusRanges.map((status) => {
          const isActive = activeStatuses.includes(status.value);
          return (
            <button
              key={status.value}
              onClick={() => onStatusToggle(status.value)}
              className={`px-3 py-1 text-xs font-bold rounded-full border transition-colors ${
                isActive
                  ? `${status.color} ring-1 ring-current`
                  : 'bg-slate-800 text-slate-500 border-slate-700 hover:bg-slate-700'
              }`}
            >
              {status.label}
            </button>
          );
        })}
      </div>

      {timeClusterFilter && (
        <div className="flex items-center gap-2 ml-auto">
          <span className="text-xs text-blue-400 bg-blue-500/10 border border-blue-500/20 px-3 py-1 rounded-full flex items-center gap-2">
            Time Filter Active
            <button
              onClick={onClearTimeFilter}
              className="hover:text-blue-200 transition-colors"
              title="Clear Time Filter"
            >
              <X className="w-3 h-3" />
            </button>
          </span>
        </div>
      )}
    </div>
  );
}
