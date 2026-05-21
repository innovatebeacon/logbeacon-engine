import React, { useState, useEffect } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, LogEntry } from '../db';
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { open } from '@tauri-apps/plugin-dialog';
import { TimelineChart } from './TimelineChart';
import { ExportMenu } from './ExportMenu';
import { FilterBar } from './FilterBar';
import { FileText, Loader2, AlertCircle, Play, Trash2, Bot, XCircle, Info } from 'lucide-react';

export function LogViewer() {
  const [filePath, setFilePath] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [format, setFormat] = useState('AUTO');
  const [processedCount, setProcessedCount] = useState(0);
  const [showHelp, setShowHelp] = useState(false);

  // Filters State
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilters, setStatusFilters] = useState<string[]>([]);
  const [timeClusterFilter, setTimeClusterFilter] = useState<{ start: number; end: number } | null>(null);

  // AI Explainer State
  const [expandedRowId, setExpandedRowId] = useState<number | null>(null);
  const [aiResponse, setAiResponse] = useState<string>('');
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Queries
  const totalCount = useLiveQuery(() => db.logs.count(), []);
  
  // High-performance filter execution
  const logs = useLiveQuery(() => {
    return db.logs.orderBy('id').reverse().filter(log => {
      // 1. Time bounds
      if (timeClusterFilter) {
        let time = new Date(log.timestamp).getTime();
        if (isNaN(time)) {
          time = new Date(log.timestamp.replace(':', ' ')).getTime();
        }
        if (time < timeClusterFilter.start || time >= timeClusterFilter.end) {
          return false;
        }
      }

      // 2. Status codes
      if (statusFilters.length > 0) {
        const s = log.status;
        const m2 = statusFilters.includes('2xx') && s >= 200 && s < 300;
        const m3 = statusFilters.includes('3xx') && s >= 300 && s < 400;
        const m4 = statusFilters.includes('4xx') && s >= 400 && s < 500;
        const m5 = statusFilters.includes('5xx') && s >= 500 && s < 600;
        if (!m2 && !m3 && !m4 && !m5) return false;
      }

      // 3. Text query regex evaluation
      if (searchQuery) {
        const q = searchQuery.toLowerCase();
        const msg = (log.message || '').toLowerCase();
        const pth = (log.path || '').toLowerCase();
        const ip = (log.message && log.message.split(' ')[0]) || ''; // approximate IP from nginx format
        
        if (!msg.includes(q) && !pth.includes(q) && !ip.includes(q)) return false;
      }

      return true;
    }).limit(100).toArray(); // Always limit the active DOM node render stream
  }, [searchQuery, statusFilters, timeClusterFilter]);

  // Exporter relies on the fully filtered dataset, but we shouldn't limit it to 100 for export.
  // We'll fetch all matching records asynchronously when export is triggered, but since ExportMenu handles it synchronously 
  // currently we'll just pass the limited UI logs or fetch them inside ExportMenu. Wait, the user wants "current filtered array of logs".
  // If we pass `logs`, it's limited to 100. Let's create an un-limited query hook or fetch on demand.
  const [fullFilteredLogs, setFullFilteredLogs] = useState<LogEntry[]>([]);
  
  useEffect(() => {
    // Keep an async reference to the full dataset for exporting.
    const fetchFull = async () => {
      const full = await db.logs.orderBy('id').reverse().filter(log => {
        if (timeClusterFilter) {
          let time = new Date(log.timestamp).getTime();
          if (isNaN(time)) time = new Date(log.timestamp.replace(':', ' ')).getTime();
          if (time < timeClusterFilter.start || time >= timeClusterFilter.end) return false;
        }
        if (statusFilters.length > 0) {
          const s = log.status;
          const m2 = statusFilters.includes('2xx') && s >= 200 && s < 300;
          const m3 = statusFilters.includes('3xx') && s >= 300 && s < 400;
          const m4 = statusFilters.includes('4xx') && s >= 400 && s < 500;
          const m5 = statusFilters.includes('5xx') && s >= 500 && s < 600;
          if (!m2 && !m3 && !m4 && !m5) return false;
        }
        if (searchQuery) {
          const q = searchQuery.toLowerCase();
          const msg = (log.message || '').toLowerCase();
          const pth = (log.path || '').toLowerCase();
          if (!msg.includes(q) && !pth.includes(q)) return false;
        }
        return true;
      }).toArray();
      setFullFilteredLogs(full);
    };
    fetchFull();
  }, [searchQuery, statusFilters, timeClusterFilter, processedCount]);

  useEffect(() => {
    let unlistenBatch: () => void;
    let unlistenFinished: () => void;

    const setupListeners = async () => {
      unlistenBatch = await listen<any[]>('log-batch', async (event) => {
        const batch = event.payload;
        if (batch && batch.length > 0) {
          try {
            await db.logs.bulkAdd(batch);
            await db.enforceRollingWindow(500000);
            setProcessedCount((prev) => prev + batch.length);
          } catch (error) {
            console.error('Error inserting batch:', error);
          }
        }
      });

      unlistenFinished = await listen<number>('log-finished', (event) => {
        setIsProcessing(false);
        console.log(`Finished processing ${event.payload} logs`);
      });
    };

    setupListeners();

    return () => {
      if (unlistenBatch) unlistenBatch();
      if (unlistenFinished) unlistenFinished();
    };
  }, []);

  const handleSelectFile = async () => {
    try {
      const selected = await open({
        multiple: false,
        filters: [{
          name: 'Log Files',
          extensions: ['log', 'txt', 'json']
        }]
      });
      if (selected && typeof selected === 'string') {
        setFilePath(selected);
      }
    } catch (err) {
      console.error('Failed to open file dialog', err);
    }
  };

  const handleStartProcessing = async () => {
    if (!filePath) return;
    setIsProcessing(true);
    setProcessedCount(0);
    try {
      await db.logs.clear(); // Clear existing logs before new load
      await invoke('read_log_file', { filePath, format });
    } catch (err) {
      console.error('Error starting log processor', err);
      setIsProcessing(false);
    }
  };

  const handleClearDb = async () => {
    await db.logs.clear();
    setProcessedCount(0);
    setFilePath(null);
  };

  const toggleStatusFilter = (status: string) => {
    setStatusFilters(prev => 
      prev.includes(status) ? prev.filter(s => s !== status) : [...prev, status]
    );
  };

  const handleExplainAI = async (log: LogEntry) => {
    if (expandedRowId === log.id) {
      setExpandedRowId(null); // Toggle close
      return;
    }
    
    setExpandedRowId(log.id ?? null);
    setAiResponse('');
    setAiError(null);
    setIsAiLoading(true);

    try {
      const response = await fetch('http://localhost:11434/api/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: 'llama3',
          prompt: `Analyze this specific server log exception line, explain the engineering cause in plain terms, and state exactly how a developer can remediate it within 3 short bullet points. Log: ${log.method} ${log.path} ${log.status} - ${log.message}`,
          stream: false
        })
      });

      if (!response.ok) throw new Error('Failed');

      const data = await response.json();
      setAiResponse(data.response);
    } catch (err) {
      setAiError("Ollama connection failed. Ensure 'llama3' is running locally on port 11434.");
    } finally {
      setIsAiLoading(false);
    }
  };

  return (
    <div className="flex flex-col h-screen w-full bg-slate-950 text-slate-300 font-sans p-6 overflow-hidden">
      
      {/* Header / Controls */}
      <div className="flex items-center justify-between mb-6 pb-4 border-b border-slate-800 shrink-0">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-blue-500/10 rounded-lg">
            <FileText className="w-6 h-6 text-blue-400" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-bold text-slate-100">LogBeacon Engine</h1>
              <button onClick={() => setShowHelp(true)} className="text-slate-500 hover:text-blue-400 transition-colors" title="How to use">
                <Info className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-500 font-mono truncate max-w-md" title={filePath || ''}>
              {filePath || 'No file selected'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <select 
            value={format} 
            onChange={(e) => setFormat(e.target.value)}
            className="bg-slate-900 border border-slate-800 text-slate-300 text-sm rounded-md focus:ring-blue-500 focus:border-blue-500 block p-2 outline-none"
            disabled={isProcessing}
          >
            <option value="AUTO">Auto Detect</option>
            <option value="NGINX">Nginx Combined</option>
            <option value="APACHE">Apache Common</option>
            <option value="JSON">Standard JSON</option>
          </select>

          <button
            onClick={handleSelectFile}
            disabled={isProcessing}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md text-sm transition-colors border border-slate-700 disabled:opacity-50"
          >
            Browse
          </button>

          <button
            onClick={handleStartProcessing}
            disabled={!filePath || isProcessing}
            className={`flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors ${
              isProcessing 
                ? 'bg-blue-600/50 text-blue-200 cursor-not-allowed' 
                : 'bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-500/20'
            } disabled:opacity-50`}
          >
            {isProcessing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
            {isProcessing ? 'Streaming...' : 'Process'}
          </button>
          
          <ExportMenu logs={fullFilteredLogs} disabled={isProcessing || totalCount === 0} />

          <button
            onClick={handleClearDb}
            disabled={isProcessing}
            className="p-2 bg-slate-900 hover:bg-red-500/20 text-slate-400 hover:text-red-400 rounded-md transition-colors border border-slate-800 disabled:opacity-50"
            title="Clear Database"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="flex-1 flex flex-col gap-6 min-h-0">
        
        {/* Top Section: Metrics & Chart */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-6 h-64 shrink-0">
          <div className="lg:col-span-1 flex flex-col gap-4">
            <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 flex flex-col justify-center flex-1 shadow-xl">
              <h3 className="text-sm font-medium text-slate-500 uppercase tracking-wider mb-1">Total Indexed</h3>
              <div className="text-4xl font-light text-slate-100 flex items-baseline gap-2">
                {totalCount?.toLocaleString() || 0}
                <span className="text-xs text-slate-500 font-medium tracking-normal">records</span>
              </div>
            </div>
            
            <div className="bg-slate-900 border border-slate-800 rounded-lg p-5 flex flex-col justify-center flex-1 shadow-xl relative overflow-hidden">
              <div className="absolute top-0 left-0 h-1 bg-gradient-to-r from-blue-500 to-indigo-500 w-full opacity-50"></div>
              <h3 className="text-sm font-medium text-slate-500 uppercase tracking-wider mb-1">Session Processed</h3>
              <div className="text-2xl font-semibold text-blue-400">
                {processedCount.toLocaleString()}
              </div>
            </div>
          </div>

          <div className="lg:col-span-3">
             <TimelineChart onFilterTime={(start, end) => setTimeClusterFilter({ start, end })} />
          </div>
        </div>

        {/* Bottom Section: Log Table */}
        <div className="flex-1 bg-slate-900 border border-slate-800 rounded-lg shadow-xl overflow-hidden flex flex-col min-h-0 relative">
          
          <FilterBar 
            onSearchChange={setSearchQuery}
            onStatusToggle={toggleStatusFilter}
            activeStatuses={statusFilters}
            timeClusterFilter={timeClusterFilter}
            onClearTimeFilter={() => setTimeClusterFilter(null)}
          />

          <div className="px-4 py-2 border-b border-slate-800 bg-slate-900/80 flex justify-between items-center text-xs">
            <h3 className="font-medium text-slate-400">
              Live Log Stream (Showing {logs?.length || 0} of {fullFilteredLogs.length.toLocaleString()} matches)
            </h3>
            {isProcessing && (
              <span className="flex items-center gap-2 text-blue-400 bg-blue-500/10 px-2 py-1 rounded-full border border-blue-500/20">
                <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse"></span>
                Receiving
              </span>
            )}
          </div>
          
          <div className="flex-1 overflow-auto p-0">
            <table className="w-full text-left text-xs font-mono whitespace-nowrap">
              <thead className="bg-slate-950/80 sticky top-0 backdrop-blur-md z-10">
                <tr>
                  <th className="px-4 py-3 text-slate-500 font-medium border-b border-slate-800">Time</th>
                  <th className="px-4 py-3 text-slate-500 font-medium border-b border-slate-800">Status</th>
                  <th className="px-4 py-3 text-slate-500 font-medium border-b border-slate-800">Method</th>
                  <th className="px-4 py-3 text-slate-500 font-medium border-b border-slate-800 w-full">Message</th>
                  <th className="px-4 py-3 text-slate-500 font-medium border-b border-slate-800">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {logs?.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-12 text-center text-slate-600 italic">
                      <div className="flex flex-col items-center justify-center gap-2">
                        <AlertCircle className="w-6 h-6 text-slate-700" />
                        No logs match the current filters.
                      </div>
                    </td>
                  </tr>
                ) : (
                  logs?.map((log, i) => {
                    const isExpanded = expandedRowId === log.id;
                    return (
                      <React.Fragment key={log.id ?? i}>
                        <tr className="hover:bg-slate-800/50 transition-colors group">
                          <td className="px-4 py-2 text-slate-400">{log.timestamp || '-'}</td>
                          <td className="px-4 py-2">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              log.status >= 200 && log.status < 300 ? 'bg-green-500/10 text-green-400 border border-green-500/20' :
                              log.status >= 300 && log.status < 400 ? 'bg-blue-500/10 text-blue-400 border border-blue-500/20' :
                              log.status >= 400 && log.status < 500 ? 'bg-yellow-500/10 text-yellow-400 border border-yellow-500/20' :
                              log.status >= 500 ? 'bg-red-500/10 text-red-400 border border-red-500/20' :
                              'bg-slate-700/30 text-slate-400 border border-slate-700'
                            }`}>
                              {log.status || 'UNK'}
                            </span>
                          </td>
                          <td className="px-4 py-2">
                            <span className={`text-[10px] font-bold ${
                              log.method === 'GET' ? 'text-blue-400' :
                              log.method === 'POST' ? 'text-green-400' :
                              log.method === 'PUT' ? 'text-yellow-400' :
                              log.method === 'DELETE' ? 'text-red-400' :
                              'text-slate-500'
                            }`}>{log.method || '-'}</span>
                          </td>
                          <td className="px-4 py-2 text-slate-500 truncate max-w-lg" title={log.message}>
                            <span className="text-slate-300 font-semibold mr-2">{log.path}</span>
                            {log.message}
                          </td>
                          <td className="px-4 py-2">
                            {log.status >= 400 && (
                              <button
                                onClick={() => handleExplainAI(log)}
                                className={`flex items-center gap-1 px-2 py-1 rounded text-[10px] font-bold transition-all border ${
                                  isExpanded 
                                    ? 'bg-purple-500/20 text-purple-300 border-purple-500/30' 
                                    : 'bg-slate-800 text-slate-400 border-slate-700 hover:bg-purple-500/10 hover:text-purple-400 hover:border-purple-500/30'
                                }`}
                              >
                                <Bot className="w-3 h-3" />
                                {isExpanded ? 'Close' : 'Explain'}
                              </button>
                            )}
                          </td>
                        </tr>
                        {isExpanded && (
                          <tr className="bg-slate-900/90 border-l-2 border-l-purple-500 relative">
                            <td colSpan={5} className="p-4">
                              <div className="bg-slate-950 rounded-lg p-4 font-sans text-sm border border-slate-800/80 shadow-inner">
                                <div className="flex items-center gap-2 mb-3 text-purple-400 font-semibold border-b border-slate-800 pb-2">
                                  <Bot className="w-4 h-4" /> Local AI Error Analysis (llama3)
                                </div>
                                
                                {isAiLoading && (
                                  <div className="flex items-center gap-3 text-slate-400">
                                    <Loader2 className="w-4 h-4 animate-spin text-purple-500" />
                                    Analyzing stack and generating remediation steps locally...
                                  </div>
                                )}

                                {aiError && (
                                  <div className="flex items-center gap-2 text-red-400 bg-red-500/10 p-3 rounded-md border border-red-500/20">
                                    <XCircle className="w-4 h-4 shrink-0" />
                                    {aiError}
                                  </div>
                                )}

                                {aiResponse && (
                                  <div className="text-slate-300 prose prose-invert prose-sm max-w-none">
                                    <pre className="whitespace-pre-wrap font-sans bg-transparent border-0 p-0 m-0 text-sm">
                                      {aiResponse}
                                    </pre>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        )}
                      </React.Fragment>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      
      {showHelp && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-slate-900 border border-slate-700 rounded-lg p-6 max-w-lg w-full shadow-2xl">
            <h2 className="text-xl font-bold text-slate-100 mb-4">How to Use LogBeacon Engine</h2>
            <div className="text-sm text-slate-300 space-y-4">
              <p>
                <strong>1. Load Logs:</strong> Click "Browse" to select your log file, then click "Process" to parse and index them locally.
              </p>
              <p>
                <strong>2. Filter & Explore:</strong> Use the interactive timeline chart to filter by time, or the search bar to filter by path/message. 
                <br /><span className="text-blue-400 mt-1 inline-block">↳ <em>To find something specific:</em></span> The user should use the Search Bar or Timeline Chart.
                <br /><span className="text-blue-400 mt-1 inline-block">↳ <em>To view the complete, raw dataset:</em></span> The user should use the Export to CSV or JSON buttons (the live stream only shows the latest 100 results).
              </p>
              <p>
                <strong>3. Local AI Explainer:</strong> The "Explain" button on error logs uses a <strong>local LLM</strong> to analyze the issue without sending your sensitive server data to the cloud.
              </p>
              <div className="bg-purple-500/10 border border-purple-500/20 p-4 rounded-md text-purple-200 mt-2">
                <p className="mb-2">To use the AI feature, you must have <a href="https://ollama.com/" target="_blank" rel="noreferrer" className="underline font-bold hover:text-purple-300 transition-colors">Ollama</a> installed and running on your computer.</p>
                <p>Run this in your terminal to download and start the model:</p>
                <code className="bg-slate-950 px-3 py-2 rounded text-purple-300 select-all mt-2 block font-mono border border-purple-500/30">ollama run llama3</code>
              </div>
            </div>
            <div className="mt-8 flex justify-end">
              <button 
                onClick={() => setShowHelp(false)}
                className="px-6 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition-colors border border-slate-700 font-medium"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
