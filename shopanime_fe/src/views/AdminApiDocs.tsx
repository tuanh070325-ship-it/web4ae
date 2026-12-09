import { useCallback, useEffect, useMemo, useState } from 'react';
import { Code2, Copy, ExternalLink, RefreshCw, RotateCcw } from 'lucide-react';
import { apiUrl } from '../lib/api';
import {
  AdminEmptyState,
  AdminPage,
  AdminPaginationBar,
  AdminPanel,
  AdminTable,
  AdminToolbar,
  adminInputClass,
  adminLabelClass,
  adminPrimaryButtonClass,
  adminSecondaryButtonClass,
  adminTableClass,
  adminTdClass,
  adminThClass,
} from '../components/admin/AdminUI';

interface OpenApiOperation {
  tags?: string[];
  summary?: string;
  operationId?: string;
  security?: Array<Record<string, string[]>>;
  parameters?: Array<{ name?: string; in?: string; required?: boolean }>;
}

interface OpenApiDocument {
  info?: { title?: string; version?: string; description?: string };
  paths?: Record<string, Record<string, OpenApiOperation>>;
}

interface ApiEndpointRow {
  id: string;
  method: string;
  path: string;
  tag: string;
  summary: string;
  operationId: string;
  requiresAuth: boolean;
  paramCount: number;
}

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

function methodBadgeClass(method: string): string {
  switch (method) {
    case 'GET':
      return 'border-sky-500/40 bg-sky-500/15 text-sky-300';
    case 'POST':
      return 'border-emerald-500/40 bg-emerald-500/15 text-emerald-300';
    case 'PUT':
    case 'PATCH':
      return 'border-amber-500/40 bg-amber-500/15 text-amber-300';
    case 'DELETE':
      return 'border-red-500/40 bg-red-500/15 text-red-300';
    default:
      return 'border-zinc-600 bg-zinc-800 text-zinc-300';
  }
}

function parseEndpoints(doc: OpenApiDocument): ApiEndpointRow[] {
  const rows: ApiEndpointRow[] = [];
  const paths = doc.paths ?? {};

  for (const [pathKey, operations] of Object.entries(paths)) {
    if (!operations || typeof operations !== 'object') continue;
    for (const methodKey of HTTP_METHODS) {
      const op = operations[methodKey.toLowerCase()];
      if (!op) continue;
      const tag = op.tags?.[0] || 'General';
      const opId = op.operationId || `${methodKey}_${pathKey}`;
      rows.push({
        id: `${methodKey}:${pathKey}`,
        method: methodKey,
        path: pathKey,
        tag,
        summary: op.summary || opId.replace(/^.*?_/, ''),
        operationId: opId,
        requiresAuth: Boolean(op.security && op.security.length > 0),
        paramCount: Array.isArray(op.parameters) ? op.parameters.length : 0,
      });
    }
  }

  return rows;
}

export function AdminApiDocs() {
  const [endpoints, setEndpoints] = useState<ApiEndpointRow[]>([]);
  const [apiTitle, setApiTitle] = useState('AkibaCore RESTful API');
  const [apiVersion, setApiVersion] = useState('1.0.0');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<'explorer' | 'swagger'>('explorer');

  const [search, setSearch] = useState('');
  const [selectedTag, setSelectedTag] = useState('ALL');
  const [selectedMethod, setSelectedMethod] = useState('ALL');
  const [sortBy, setSortBy] = useState<'path' | 'tag' | 'method'>('tag');
  const [page, setPage] = useState(1);
  const limit = 20;

  const swaggerUiUrl = apiUrl('/docs');
  const openApiJsonUrl = apiUrl('/docs-json');

  const loadSpec = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch(openApiJsonUrl);
      if (!response.ok) {
        throw new Error(`OpenAPI spec returned HTTP ${response.status}`);
      }
      const raw: unknown = await response.json();
      if (!raw || typeof raw !== 'object') {
        throw new Error('Invalid OpenAPI document');
      }
      const doc = raw as OpenApiDocument;
      setApiTitle(doc.info?.title || 'AkibaCore RESTful API');
      setApiVersion(doc.info?.version || '1.0.0');
      setEndpoints(parseEndpoints(doc));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load live OpenAPI specification');
    } finally {
      setLoading(false);
    }
  }, [openApiJsonUrl]);

  useEffect(() => {
    void loadSpec();
  }, [loadSpec]);

  const tags = useMemo(() => {
    const unique = new Set(endpoints.map((item) => item.tag));
    return [...unique].sort((a, b) => a.localeCompare(b));
  }, [endpoints]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = endpoints.filter((item) => {
      if (selectedTag !== 'ALL' && item.tag !== selectedTag) return false;
      if (selectedMethod !== 'ALL' && item.method !== selectedMethod) return false;
      if (!q) return true;
      return (
        item.path.toLowerCase().includes(q) ||
        item.tag.toLowerCase().includes(q) ||
        item.summary.toLowerCase().includes(q) ||
        item.method.toLowerCase().includes(q)
      );
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'method') return a.method.localeCompare(b.method) || a.path.localeCompare(b.path);
      if (sortBy === 'path') return a.path.localeCompare(b.path) || a.method.localeCompare(b.method);
      return a.tag.localeCompare(b.tag) || a.path.localeCompare(b.path);
    });
  }, [endpoints, search, selectedTag, selectedMethod, sortBy]);

  useEffect(() => {
    setPage(1);
  }, [search, selectedTag, selectedMethod, sortBy]);

  const paged = useMemo(() => {
    const start = (page - 1) * limit;
    return filtered.slice(start, start + limit);
  }, [filtered, page]);

  const handleReset = () => {
    setSearch('');
    setSelectedTag('ALL');
    setSelectedMethod('ALL');
    setSortBy('tag');
    setPage(1);
  };

  const handleCopyCurl = async (row: ApiEndpointRow) => {
    const origin = openApiJsonUrl.replace(/\/api\/docs-json$/, '');
    const authPart = row.requiresAuth ? ' -H "Authorization: Bearer <TOKEN>"' : '';
    const curl = `curl -X ${row.method} "${origin}${row.path}"${authPart}`;
    await navigator.clipboard.writeText(curl);
    setCopiedId(row.id);
    window.setTimeout(() => setCopiedId(null), 1800);
  };

  return (
    <AdminPage
      title={`${apiTitle} (v${apiVersion})`}
      description="Live OpenAPI 3.0 Explorer & Embedded Swagger UI — automatically synced from NestJS backend controllers."
      message={copiedId ? 'Copied cURL command to clipboard' : null}
    >
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded border border-[#343d43] bg-[#171d21] p-1">
          <button
            type="button"
            onClick={() => setViewMode('explorer')}
            className={`rounded px-3.5 py-1.5 text-sm font-bold transition-colors ${
              viewMode === 'explorer' ? 'bg-[#e63946] text-white' : 'text-zinc-300 hover:text-white'
            }`}
          >
            API Catalog ({endpoints.length})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('swagger')}
            className={`rounded px-3.5 py-1.5 text-sm font-bold transition-colors ${
              viewMode === 'swagger' ? 'bg-[#e63946] text-white' : 'text-zinc-300 hover:text-white'
            }`}
          >
            Interactive Swagger UI
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void loadSpec()} className={adminSecondaryButtonClass}>
            <RefreshCw className="h-4 w-4" />
            Sync Live Spec
          </button>
          <a
            href={swaggerUiUrl}
            target="_blank"
            rel="noreferrer"
            className={adminPrimaryButtonClass}
          >
            <ExternalLink className="mr-2 h-4 w-4" />
            Open Swagger UI
          </a>
        </div>
      </div>

      {viewMode === 'swagger' ? (
        <AdminPanel className="border border-[#273037]">
          <iframe
            title="AkibaCore Swagger UI"
            src={swaggerUiUrl}
            className="h-[78vh] w-full bg-white"
          />
        </AdminPanel>
      ) : (
        <>
          <AdminToolbar>
            <div className="min-w-[220px] flex-1">
              <label className={adminLabelClass}>Search Endpoint / Operation</label>
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search /api/payments, chatbot, orders..."
                className={`${adminInputClass} w-full`}
              />
            </div>

            <div className="w-full sm:w-56">
              <label className={adminLabelClass}>Module Tag</label>
              <select
                value={selectedTag}
                onChange={(e) => setSelectedTag(e.target.value)}
                className={`${adminInputClass} w-full`}
              >
                <option value="ALL">All Modules ({tags.length})</option>
                {tags.map((tag) => (
                  <option key={tag} value={tag}>
                    {tag}
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full sm:w-36">
              <label className={adminLabelClass}>HTTP Method</label>
              <select
                value={selectedMethod}
                onChange={(e) => setSelectedMethod(e.target.value)}
                className={`${adminInputClass} w-full`}
              >
                <option value="ALL">All Methods</option>
                {HTTP_METHODS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>

            <div className="w-full sm:w-40">
              <label className={adminLabelClass}>Sort By</label>
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as 'path' | 'tag' | 'method')}
                className={`${adminInputClass} w-full`}
              >
                <option value="tag">Module Tag</option>
                <option value="path">Endpoint Path</option>
                <option value="method">HTTP Method</option>
              </select>
            </div>

            <div className="flex items-center gap-3">
              <span className="text-xs font-black uppercase tracking-wide text-zinc-400">
                {filtered.length} / {endpoints.length} routes
              </span>
              <button type="button" onClick={handleReset} className={adminSecondaryButtonClass}>
                <RotateCcw className="h-4 w-4" />
                Reset
              </button>
            </div>
          </AdminToolbar>

          {loading ? (
            <AdminEmptyState message="Loading live OpenAPI 3.0 specification from NestJS backend..." />
          ) : error ? (
            <AdminEmptyState message={`Failed to load OpenAPI spec: ${error}`} />
          ) : filtered.length === 0 ? (
            <AdminEmptyState message="No API endpoints match the current filters." />
          ) : (
            <>
              <AdminTable>
                <table className={adminTableClass}>
                  <thead className="border-b border-[#273037] bg-[#12171b]">
                    <tr>
                      <th className={adminThClass}>Method</th>
                      <th className={adminThClass}>Endpoint Path</th>
                      <th className={adminThClass}>Module Tag</th>
                      <th className={adminThClass}>Operation</th>
                      <th className={adminThClass}>Auth</th>
                      <th className={adminThClass}>Quick cURL</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#232b31]">
                    {paged.map((row) => (
                      <tr key={row.id} className="transition-colors hover:bg-white/[0.03]">
                        <td className={adminTdClass}>
                          <span
                            className={`inline-flex min-w-[64px] items-center justify-center rounded border px-2.5 py-0.5 text-xs font-black ${methodBadgeClass(
                              row.method,
                            )}`}
                          >
                            {row.method}
                          </span>
                        </td>
                        <td className={`${adminTdClass} font-mono text-xs font-bold text-white`}>
                          {row.path}
                        </td>
                        <td className={adminTdClass}>
                          <span className="inline-flex items-center gap-1.5 rounded bg-white/[0.05] px-2.5 py-1 text-xs font-semibold text-zinc-300">
                            <Code2 className="h-3.5 w-3.5 text-red-400" />
                            {row.tag}
                          </span>
                        </td>
                        <td className={`${adminTdClass} text-zinc-300`}>{row.summary}</td>
                        <td className={adminTdClass}>
                          {row.requiresAuth ? (
                            <span className="rounded border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 text-xs font-bold text-amber-300">
                              Bearer JWT
                            </span>
                          ) : (
                            <span className="rounded border border-zinc-700 bg-zinc-800/80 px-2 py-0.5 text-xs font-bold text-zinc-400">
                              Public
                            </span>
                          )}
                        </td>
                        <td className={adminTdClass}>
                          <button
                            type="button"
                            onClick={() => void handleCopyCurl(row)}
                            className="inline-flex items-center gap-1.5 rounded border border-[#343d43] bg-[#101417] px-2.5 py-1 text-xs font-bold text-zinc-300 transition-colors hover:border-red-500/70 hover:text-white"
                          >
                            <Copy className="h-3.5 w-3.5" />
                            {copiedId === row.id ? 'Copied' : 'Copy cURL'}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </AdminTable>

              <AdminPaginationBar
                meta={{ page, limit, total: filtered.length }}
                onPageChange={setPage}
              />
            </>
          )}
        </>
      )}
    </AdminPage>
  );
}
