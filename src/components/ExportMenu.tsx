import { useState } from 'react';
import { Download, FileJson, FileSpreadsheet, FileText, ChevronDown, Loader2 } from 'lucide-react';
import { LogEntry } from '../db';

interface ExportMenuProps {
  logs: LogEntry[];
  disabled: boolean;
}

export function ExportMenu({ logs, disabled }: ExportMenuProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [isExporting, setIsExporting] = useState(false);

  const triggerDownload = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleExportCSV = async () => {
    setIsOpen(false);
    setIsExporting(true);
    
    // Use setTimeout to allow UI to render loading state before heavy processing
    setTimeout(() => {
      try {
        if (logs.length === 0) return;
        const headers = ['id', 'timestamp', 'method', 'status', 'path', 'message', 'log_type'];
        const csvRows = [headers.join(',')];
        
        for (const log of logs) {
          const row = headers.map(header => {
            const val = (log as any)[header] ?? '';
            // Escape quotes and wrap in quotes if contains comma
            const strVal = String(val).replace(/"/g, '""');
            return `"${strVal}"`;
          });
          csvRows.push(row.join(','));
        }
        
        const blob = new Blob([csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' });
        triggerDownload(blob, `logbeacon-export-${Date.now()}.csv`);
      } catch (e) {
        console.error('Export CSV Failed', e);
      } finally {
        setIsExporting(false);
      }
    }, 50);
  };

  const handleExportJSON = async () => {
    setIsOpen(false);
    setIsExporting(true);

    setTimeout(() => {
      try {
        const jsonStr = JSON.stringify(logs, null, 2);
        const blob = new Blob([jsonStr], { type: 'application/json' });
        triggerDownload(blob, `logbeacon-export-${Date.now()}.json`);
      } catch (e) {
        console.error('Export JSON Failed', e);
      } finally {
        setIsExporting(false);
      }
    }, 50);
  };

  const handleExportMarkdown = async () => {
    setIsOpen(false);
    setIsExporting(true);

    setTimeout(() => {
      try {
        const total = logs.length;
        let s2xx = 0, s3xx = 0, s4xx = 0, s5xx = 0;
        
        logs.forEach(log => {
          if (log.status >= 200 && log.status < 300) s2xx++;
          else if (log.status >= 300 && log.status < 400) s3xx++;
          else if (log.status >= 400 && log.status < 500) s4xx++;
          else if (log.status >= 500 && log.status < 600) s5xx++;
        });

        const p2xx = total > 0 ? ((s2xx / total) * 100).toFixed(1) : '0';
        const p3xx = total > 0 ? ((s3xx / total) * 100).toFixed(1) : '0';
        const p4xx = total > 0 ? ((s4xx / total) * 100).toFixed(1) : '0';
        const p5xx = total > 0 ? ((s5xx / total) * 100).toFixed(1) : '0';

        const md = `# LogBeacon Audit Report
Generated: ${new Date().toISOString()}

## Summary
- **Total Logs Tracked:** ${total.toLocaleString()}
- **Success (2xx):** ${s2xx.toLocaleString()} (${p2xx}%)
- **Redirection (3xx):** ${s3xx.toLocaleString()} (${p3xx}%)
- **Client Error (4xx):** ${s4xx.toLocaleString()} (${p4xx}%)
- **Server Error (5xx):** ${s5xx.toLocaleString()} (${p5xx}%)

---
*Report generated securely and locally via LogBeacon Engine.*
`;
        const blob = new Blob([md], { type: 'text/markdown' });
        triggerDownload(blob, `logbeacon-audit-${Date.now()}.md`);
      } catch (e) {
        console.error('Export MD Failed', e);
      } finally {
        setIsExporting(false);
      }
    }, 50);
  };

  return (
    <div className="relative inline-block text-left">
      <div>
        <button
          type="button"
          disabled={disabled || isExporting}
          onClick={() => setIsOpen(!isOpen)}
          className={`flex items-center gap-2 px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md text-sm transition-colors border border-slate-700 disabled:opacity-50 ${isExporting ? 'cursor-not-allowed opacity-70' : ''}`}
        >
          {isExporting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />}
          {isExporting ? 'Exporting...' : 'Export'}
          <ChevronDown className="w-4 h-4 text-slate-400" />
        </button>
      </div>

      {isOpen && !isExporting && !disabled && (
        <>
          <div className="fixed inset-0 z-10" onClick={() => setIsOpen(false)}></div>
          <div className="origin-top-right absolute right-0 mt-2 w-48 rounded-md shadow-lg bg-slate-900 border border-slate-700 ring-1 ring-black ring-opacity-5 z-20 overflow-hidden">
            <div className="py-1" role="menu" aria-orientation="vertical" aria-labelledby="options-menu">
              <button
                onClick={handleExportCSV}
                className="flex items-center gap-3 w-full text-left px-4 py-3 text-sm text-slate-300 hover:bg-slate-800 hover:text-white transition-colors"
                role="menuitem"
              >
                <FileSpreadsheet className="w-4 h-4 text-green-400" />
                Export as CSV
              </button>
              <button
                onClick={handleExportJSON}
                className="flex items-center gap-3 w-full text-left px-4 py-3 text-sm text-slate-300 hover:bg-slate-800 hover:text-white transition-colors border-t border-slate-800/50"
                role="menuitem"
              >
                <FileJson className="w-4 h-4 text-yellow-400" />
                Export as JSON
              </button>
              <button
                onClick={handleExportMarkdown}
                className="flex items-center gap-3 w-full text-left px-4 py-3 text-sm text-slate-300 hover:bg-slate-800 hover:text-white transition-colors border-t border-slate-800/50"
                role="menuitem"
              >
                <FileText className="w-4 h-4 text-blue-400" />
                Export MD Report
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
