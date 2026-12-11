'use client';
import BackLink from '@/components/BackLink';

import { useMemo, useState } from 'react';
import { Cinzel, Manrope } from 'next/font/google';
import { CourtSourceError, courtSourceError } from '@/views/components/CourtSourceStatus';
import { downloadBase64File, downloadBlobFile } from '@/lib/download';

const cinzel = Cinzel({
  subsets: ['latin'],
  weight: ['600', '700'],
});

const manrope = Manrope({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
});

type DateOption = { value: string; label: string };
type CourtOption = { value: string; label: string };
type PdfLink = { label: string; url: string };

type CourtSearchResult = {
  listTypeLabel: string;
  listDate: string;
  courtNo: string;
  courtLabel: string;
  links: PdfLink[];
};

type CounselSearchResult = {
  listTypeLabel: string;
  listDate: string;
  counselName: string;
  totalRows: number;
  previewRows: Array<Record<string, string | number | null>>;
  excel: {
    filename: string;
    base64: string;
  };
};

type CounselCaptchaChallenge = {
  challengeId: string;
  imageBase64: string;
  mimeType: string;
  expiresAt: string;
  prompt: string;
  suggestedCode?: string;
};

type MediationListLink = {
  label: string;
  url: string;
};

type MediationListRow = {
  date: string;
  lists: MediationListLink[];
};

type MediationResult = {
  allahabad: MediationListRow[];
  lucknow: MediationListRow[];
};

type ApiSuccess<T> = {
  success: true;
  result: T;
};

type ApiFailure = {
  success: false;
  error?: string;
};

type BenchKey = 'allahabad' | 'lucknow';
type MediationCity = 'allahabad' | 'lucknow';
type ActiveTile = 'allahabad' | 'lucknow' | 'mediation' | null;
type SearchType = 'court' | 'counsel';

const LIST_TYPE = 'Z';

const tiles: Array<{
  key: ActiveTile;
  label: string;
  caption: string;
}> = [
  {
    key: 'allahabad',
    label: 'Cause List Allahabad',
    caption: 'Simplified court/counsel search',
  },
  {
    key: 'lucknow',
    label: 'Cause List Lucknow Bench',
    caption: 'Simplified court/counsel search',
  },
  {
    key: 'mediation',
    label: 'Mediation Causelist',
    caption: 'In-app city tabs + downloads',
  },
];

function readApiError(payload: unknown): string {
  if (!payload || typeof payload !== 'object') return 'Request failed';
  const maybeError = (payload as { error?: unknown }).error;
  if (typeof maybeError === 'string' && maybeError.trim()) return maybeError;
  return 'Request failed';
}

async function parseRawApiResult<T>(response: Response): Promise<T> {
  let payload: ApiSuccess<T> | ApiFailure | undefined;
  try {
    payload = (await response.json()) as ApiSuccess<T> | ApiFailure;
  } catch {
    throw new Error('Invalid API response');
  }

  if (!response.ok || !payload?.success) {
    throw new Error(readApiError(payload));
  }
  return payload.result;
}

function formatPreviewColumnLabel(column: string): string {
  return column
    .replace(/_/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());
}

export default function CauseListPage() {
  const [cacheStatus, setCacheStatus] = useState<{ cachedAt?: string; cacheStale?: boolean } | null>(null);
  async function parseApiResult<T>(response: Response): Promise<T> {
    const value = await parseRawApiResult<T>(response);
    setCacheStatus(value && typeof value === 'object' ? value as { cachedAt?: string; cacheStale?: boolean } : null);
    return value;
  }
  const [activeTile, setActiveTile] = useState<ActiveTile>(null);
  const [searchType, setSearchType] = useState<SearchType>('court');
  const [dates, setDates] = useState<DateOption[]>([]);
  const [selectedDate, setSelectedDate] = useState('');
  const [loadingDates, setLoadingDates] = useState(false);

  const [courtOptions, setCourtOptions] = useState<CourtOption[]>([]);
  const [selectedCourtNo, setSelectedCourtNo] = useState('');
  const [loadingCourtOptions, setLoadingCourtOptions] = useState(false);

  const [loadingSearch, setLoadingSearch] = useState(false);
  const [courtResult, setCourtResult] = useState<CourtSearchResult | null>(null);
  const [selectedPdfUrl, setSelectedPdfUrl] = useState('');
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const [counselName, setCounselName] = useState('');
  const [counselResult, setCounselResult] = useState<CounselSearchResult | null>(null);
  const [counselCaptchaChallenge, setCounselCaptchaChallenge] = useState<CounselCaptchaChallenge | null>(null);
  const [counselCaptchaCode, setCounselCaptchaCode] = useState('');
  const [mediationData, setMediationData] = useState<MediationResult | null>(null);
  const [mediationCity, setMediationCity] = useState<MediationCity>('allahabad');
  const [loadingMediation, setLoadingMediation] = useState(false);
  const [downloadingMediationUrl, setDownloadingMediationUrl] = useState<string | null>(null);

  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const previewColumns = useMemo(() => {
    if (!counselResult?.previewRows?.length) return [] as string[];
    const seen = new Set<string>();
    for (const row of counselResult.previewRows) {
      for (const key of Object.keys(row)) {
        seen.add(key);
      }
    }
    return Array.from(seen);
  }, [counselResult]);

  const activeBench: BenchKey | null =
    activeTile === 'allahabad' || activeTile === 'lucknow' ? activeTile : null;

  function benchLabel(bench: BenchKey): string {
    return bench === 'allahabad' ? 'Cause List Allahabad' : 'Cause List Lucknow Bench';
  }

  function resetResultState() {
    setCourtResult(null);
    setSelectedPdfUrl('');
    setCounselResult(null);
    setCounselCaptchaChallenge(null);
    setCounselCaptchaCode('');
  }

  function resetBenchState() {
    setDates([]);
    setSelectedDate('');
    setCourtOptions([]);
    setSelectedCourtNo('');
    setCounselName('');
    resetResultState();
  }

  function resetMediationState() {
    setMediationCity('allahabad');
  }

  async function loadDates(bench: BenchKey) {
    setError('');
    setInfo('');
    setLoadingDates(true);
    try {
      const response = await fetch(`/api/cause-list/${bench}/dates?listType=${LIST_TYPE}`);
      const result = await parseApiResult<{
        listType: string;
        listTypeLabel: string;
        dates: DateOption[];
      }>(response);
      setDates(result.dates);
      setSelectedDate(result.dates[0]?.value || '');
      setInfo(`Loaded ${result.dates.length} listing dates.`);
    } catch (e) {
      setError(courtSourceError(e, 'Unable to load listing dates.'));
    } finally {
      setLoadingDates(false);
    }
  }

  async function activateBenchTile(bench: BenchKey) {
    setActiveTile(bench);
    setError('');
    setInfo('');
    resetBenchState();
    resetMediationState();
    if (!loadingDates) {
      await loadDates(bench);
    }
  }

  async function loadMediationData() {
    setError('');
    setInfo('');
    setLoadingMediation(true);
    try {
      const response = await fetch('/api/cause-list/mediation/list');
      const result = await parseApiResult<MediationResult>(response);
      setMediationData(result);
      setInfo(
        `Loaded mediation lists: Allahabad ${result.allahabad.length}, Lucknow ${result.lucknow.length}.`
      );
    } catch (e) {
      setError(courtSourceError(e, 'Unable to load mediation cause lists.'));
    } finally {
      setLoadingMediation(false);
    }
  }

  async function activateMediationTile() {
    setActiveTile('mediation');
    setError('');
    setInfo('');
    resetBenchState();
    resetMediationState();
    if (!mediationData && !loadingMediation) {
      await loadMediationData();
    }
  }

  async function handleNext() {
    setError('');
    setInfo('');
    resetResultState();

    if (!selectedDate) {
      setError('Please select listing date first.');
      return;
    }
    if (!activeBench) {
      setError('Please choose Allahabad or Lucknow tile first.');
      return;
    }

    if (searchType === 'court') {
      setLoadingCourtOptions(true);
      try {
        const response = await fetch(`/api/cause-list/${activeBench}/court-options`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            listType: LIST_TYPE,
            listDate: selectedDate,
          }),
        });
        const result = await parseApiResult<{
          listType: string;
          listDate: string;
          options: CourtOption[];
        }>(response);
        setCourtOptions(result.options);
        setSelectedCourtNo(result.options[0]?.value || '');
        setInfo('Court numbers loaded. Choose one and click Search.');
      } catch (e) {
        setError(courtSourceError(e, 'Unable to load court numbers.'));
      } finally {
        setLoadingCourtOptions(false);
      }
      return;
    }

    setCourtOptions([]);
    setSelectedCourtNo('');
    setInfo('Enter counsel name and click Search.');
  }

  async function handleCourtSearch() {
    setError('');
    setInfo('');
    setCourtResult(null);
    setCounselResult(null);

    if (!selectedDate || !selectedCourtNo) {
      setError('Please select listing date and court number.');
      return;
    }
    if (!activeBench) {
      setError('Please choose Allahabad or Lucknow tile first.');
      return;
    }

    setLoadingSearch(true);
    try {
      const response = await fetch(`/api/cause-list/${activeBench}/court-search`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          listType: LIST_TYPE,
          listDate: selectedDate,
          courtNo: selectedCourtNo,
        }),
      });
      const result = await parseApiResult<CourtSearchResult>(response);
      setCourtResult(result);
      const firstLink = result.links[0]?.url || '';
      setSelectedPdfUrl(firstLink);
      setInfo(result.links.length > 0 ? `Found ${result.links.length} list PDF link(s).` : 'No PDF links found for this selection.');
    } catch (e) {
      setError(courtSourceError(e, 'Unable to search the court cause list.'));
    } finally {
      setLoadingSearch(false);
    }
  }

  async function handleDownloadCourtPdf() {
    setError('');
    if (!selectedPdfUrl) {
      setError('Please select a list PDF first.');
      return;
    }
    if (!activeBench) {
      setError('Please choose Allahabad or Lucknow tile first.');
      return;
    }

    setDownloadingPdf(true);
    try {
      const response = await fetch(`/api/cause-list/${activeBench}/court-download`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/octet-stream' },
        signal: AbortSignal.timeout(90000),
        body: JSON.stringify({ pdfUrl: selectedPdfUrl }),
      });
      if (!response.ok) {
        const failure = await response.json();
        throw new Error(failure.error || 'Unable to download this file.');
      }
      const filename = response.headers.get('content-disposition')?.match(/filename="([^"\r\n]+)"/)?.[1] || 'cause-list.pdf';
      downloadBlobFile(filename, await response.blob());
      setInfo('PDF downloaded.');
    } catch (e) {
      setError(e instanceof Error && ['TimeoutError', 'AbortError'].includes(e.name) ? 'Download timed out. Please retry or select an individual court.' : e instanceof Error ? e.message : 'Unable to download the court PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleCounselSearch() {
    setError('');
    setInfo('');
    setCourtResult(null);
    setCounselResult(null);
    setCounselCaptchaChallenge(null);
    setCounselCaptchaCode('');

    if (!selectedDate) {
      setError('Please select listing date.');
      return;
    }
    if (counselName.trim().length < 4) {
      setError('Counsel name must be at least 4 characters.');
      return;
    }
    if (!activeBench) {
      setError('Please choose Allahabad or Lucknow tile first.');
      return;
    }

    setLoadingSearch(true);
    try {
      await requestCounselSearch(`/api/cause-list/${activeBench}/counsel-search`, {
        listType: LIST_TYPE,
        listDate: selectedDate,
        counselName: counselName.trim(),
      });
    } catch (e) {
      setError(courtSourceError(e, 'Unable to search the court cause list.'));
    } finally {
      setLoadingSearch(false);
    }
  }

  async function requestCounselSearch(url: string, body: Record<string, string>) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const payload = await response.json() as {
      success?: boolean;
      result?: CounselSearchResult;
      code?: string;
      error?: string;
      captchaChallenge?: CounselCaptchaChallenge;
    };
    if (payload.success && payload.result) {
      setCounselCaptchaChallenge(null);
      setCounselCaptchaCode('');
      setCounselResult(payload.result);
      setInfo(`Found ${payload.result.totalRows} row(s).`);
      return;
    }
    if (payload.code === 'captcha_required' && payload.captchaChallenge) {
      setCounselCaptchaChallenge(payload.captchaChallenge);
      setCounselCaptchaCode((payload.captchaChallenge.suggestedCode || '').replace(/[^a-z0-9]/gi, '').slice(0, 8));
      setError(payload.error || 'Enter the captcha shown to continue.');
      return;
    }
    throw new Error(payload.error || 'Counsel search failed');
  }

  async function submitCounselCaptcha() {
    if (!activeBench || !counselCaptchaChallenge) return;
    setLoadingSearch(true);
    setError('');
    try {
      await requestCounselSearch(`/api/cause-list/${activeBench}/counsel-search`, {
        challengeId: counselCaptchaChallenge.challengeId,
        captchaCode: counselCaptchaCode,
      });
    } catch (e) {
      setError(courtSourceError(e, 'Unable to submit the captcha to the court.'));
    } finally {
      setLoadingSearch(false);
    }
  }

  function handleDownloadCounselExcel() {
    if (!counselResult?.excel?.base64) return;
    downloadBase64File(
      counselResult.excel.filename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      counselResult.excel.base64
    );
  }

  async function handleDownloadMediationFile(fileUrl: string) {
    setError('');
    setDownloadingMediationUrl(fileUrl);
    try {
      const response = await fetch('/api/cause-list/mediation/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/octet-stream' },
        signal: AbortSignal.timeout(90000),
        body: JSON.stringify({ fileUrl }),
      });
      if (!response.ok) {
        const failure = await response.json();
        throw new Error(failure.error || 'Unable to download this file.');
      }
      const filename = response.headers.get('content-disposition')?.match(/filename="([^"\r\n]+)"/)?.[1] || 'mediation-list';
      downloadBlobFile(filename, await response.blob());
      setInfo('Mediation list downloaded.');
    } catch (e) {
      setError(e instanceof Error && ['TimeoutError', 'AbortError'].includes(e.name) ? 'Download timed out. Please retry.' : e instanceof Error ? e.message : 'Unable to download the mediation list.');
    } finally {
      setDownloadingMediationUrl(null);
    }
  }

  const mediationRows =
    mediationCity === 'allahabad'
      ? mediationData?.allahabad || []
      : mediationData?.lucknow || [];

  return (
    <div
      className={`min-h-screen ${manrope.className}`}
    >
      <div className="mx-auto max-w-6xl px-4 pb-16 pt-10 sm:pt-14">
        <BackLink className="mb-4 inline-flex text-sm font-medium text-cyan-400 hover:text-cyan-300">← Back</BackLink>
        <div className="glass-card-lg p-5 sm:p-8">
          <div className="mx-auto max-w-4xl text-center">
            <p className="text-xs tracking-[0.28em] text-orange-300/80 sm:text-sm">
              CAUSE LIST PORTAL
            </p>
            <h1
              className={`mt-3 text-2xl font-semibold tracking-wide text-orange-400 sm:text-4xl ${cinzel.className}`}
            >
              HIGH COURT OF JUDICATURE AT ALLAHABAD
            </h1>
          </div>

          <div className="mx-auto mt-8 grid max-w-3xl grid-cols-1 gap-4 sm:mt-10">
            {tiles.map((tile) => (
              <button
                key={tile.label}
                type="button"
                onClick={async () => {
                  if (tile.key === 'allahabad' || tile.key === 'lucknow') {
                    await activateBenchTile(tile.key);
                    return;
                  }
                  if (tile.key === 'mediation') {
                    await activateMediationTile();
                  }
                }}
                className={`rounded-2xl border p-5 text-left transition ${
                  activeTile === tile.key
                    ? 'border-cyan-200/70 bg-slate-900/70'
                    : 'border-white/15 bg-slate-900/35 hover:border-white/30'
                }`}
              >
                <p className="text-center text-sm font-semibold uppercase tracking-[0.08em] text-slate-100/90 sm:text-base">
                  {tile.label}
                </p>
                <p className="mt-2 text-center text-xs text-slate-300/75">{tile.caption}</p>
              </button>
            ))}
          </div>

          {activeBench && (
            <div className="mx-auto mt-8 max-w-3xl rounded-2xl border border-cyan-200/20 bg-slate-900/55 p-4 sm:mt-10 sm:p-6">
              <h2 className="text-base font-semibold uppercase tracking-[0.08em] text-cyan-100 sm:text-lg">
                {benchLabel(activeBench)}
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                Select listing date and search type. Advocate Roll No wise is intentionally excluded.
              </p>

              <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-200">
                    Listing Date
                  </label>
                  <select
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-slate-500/40 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-300"
                    disabled={loadingDates}
                  >
                    <option value="">
                      {loadingDates ? 'Connecting to court for dates...' : 'Select listing date'}
                    </option>
                    {dates.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-200">
                    Search Type
                  </label>
                  <div className="mt-2 space-y-2 text-sm text-slate-100">
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="cause-list-search-type"
                        checked={searchType === 'court'}
                        onChange={() => setSearchType('court')}
                      />
                      <span>Court Wise</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="radio"
                        name="cause-list-search-type"
                        checked={searchType === 'counsel'}
                        onChange={() => setSearchType('counsel')}
                      />
                      <span>Counsel Wise</span>
                    </label>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={handleNext}
                  className="rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-60"
                  disabled={loadingDates || loadingCourtOptions || loadingSearch}
                >
                  {loadingCourtOptions ? 'Connecting to court...' : 'Next'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (activeBench) {
                      void loadDates(activeBench);
                    }
                  }}
                  className="rounded-lg border border-slate-400/40 px-4 py-2 text-sm font-semibold text-slate-100 hover:border-slate-300/80"
                  disabled={loadingDates}
                >
                  Refresh Dates
                </button>
              </div>

              {searchType === 'court' && courtOptions.length > 0 && (
                <div className="mt-5 rounded-xl border border-slate-500/30 bg-slate-950/40 p-4">
                  <label className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-200">
                    Court Number
                  </label>
                  <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                    <select
                      value={selectedCourtNo}
                      onChange={(e) => setSelectedCourtNo(e.target.value)}
                      className="w-full rounded-lg border border-slate-500/40 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-300"
                    >
                      {courtOptions.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={handleCourtSearch}
                      className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-400 disabled:opacity-60"
                      disabled={loadingSearch}
                    >
                      {loadingSearch ? 'Searching court records...' : 'Search'}
                    </button>
                  </div>

                  {courtResult && (
                    <div className="mt-4 rounded-lg border border-slate-500/30 bg-slate-900/55 p-3">
                      <p className="text-xs text-slate-300">
                        {courtResult.listTypeLabel} | {courtResult.courtLabel} |{' '}
                        {courtResult.listDate}
                      </p>
                      {courtResult.links.length > 0 && (
                        <div className="mt-3 flex flex-col gap-3 sm:flex-row">
                          <select
                            value={selectedPdfUrl}
                            onChange={(e) => setSelectedPdfUrl(e.target.value)}
                            className="w-full rounded-lg border border-slate-500/40 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-300"
                          >
                            {courtResult.links.map((link) => (
                              <option key={link.url} value={link.url}>
                                {link.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            onClick={handleDownloadCourtPdf}
                            className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                            disabled={downloadingPdf}
                          >
                            {downloadingPdf ? 'Downloading from court...' : 'Download PDF'}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}

              {searchType === 'counsel' && (
                <div className="mt-5 rounded-xl border border-slate-500/30 bg-slate-950/40 p-4">
                  <label className="text-xs font-semibold uppercase tracking-[0.08em] text-slate-200">
                    Counsel Name
                  </label>
                  <div className="mt-2 flex flex-col gap-3 sm:flex-row">
                    <input
                      value={counselName}
                      onChange={(e) => setCounselName(e.target.value)}
                      placeholder="Enter counsel name (e.g. Amit Kumar)"
                      className="w-full rounded-lg border border-slate-500/40 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none placeholder:text-slate-400 focus:border-cyan-300"
                    />
                    <button
                      type="button"
                      onClick={handleCounselSearch}
                      className="rounded-lg bg-orange-500 px-4 py-2 text-sm font-semibold text-white hover:bg-orange-400 disabled:opacity-60"
                      disabled={loadingSearch}
                    >
                      {loadingSearch ? 'Searching court records...' : 'Search'}
                    </button>
                  </div>

                  {counselCaptchaChallenge && (
                    <div className="mt-4 rounded-xl border border-amber-400/30 bg-amber-500/10 p-4">
                      <p className="text-sm text-amber-100">{counselCaptchaChallenge.prompt}</p>
                      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end">
                        <img
                          src={`data:${counselCaptchaChallenge.mimeType};base64,${counselCaptchaChallenge.imageBase64}`}
                          alt="Allahabad counsel search captcha"
                          className="h-16 w-auto rounded-lg bg-white p-1"
                        />
                        <input
                          value={counselCaptchaCode}
                          onChange={(e) => setCounselCaptchaCode(e.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 8))}
                          placeholder="Enter captcha"
                          className="rounded-lg border border-slate-500/40 bg-slate-950/80 px-3 py-2 text-sm text-slate-100 outline-none focus:border-cyan-300"
                        />
                        <button
                          type="button"
                          onClick={submitCounselCaptcha}
                          disabled={loadingSearch || counselCaptchaCode.length < 4}
                          className="rounded-lg bg-cyan-600 px-4 py-2 text-sm font-semibold text-white hover:bg-cyan-500 disabled:opacity-60"
                        >
                          {loadingSearch ? 'Sending to court...' : 'Submit Captcha'}
                        </button>
                        <button
                          type="button"
                          onClick={handleCounselSearch}
                          disabled={loadingSearch}
                          className="rounded-lg border border-slate-500/50 px-4 py-2 text-sm font-semibold text-slate-100 disabled:opacity-60"
                        >
                          New Captcha
                        </button>
                      </div>
                    </div>
                  )}

                  {counselResult && (
                    <div className="mt-4 rounded-lg border border-slate-500/30 bg-slate-900/55 p-3">
                      <p className="text-xs text-slate-300">
                        {counselResult.listTypeLabel} | {counselResult.listDate} | Rows:{' '}
                        {counselResult.totalRows}
                      </p>
                      <div className="mt-3">
                        <button
                          type="button"
                          onClick={handleDownloadCounselExcel}
                          className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500"
                        >
                          Download Excel
                        </button>
                      </div>

                      {counselResult.previewRows.length > 0 && (
                        <div className="mt-4 space-y-3">
                          {counselResult.previewRows.map((row, idx) => {
                            const rowEntries = previewColumns.filter((column) => {
                              const value = row[column];
                              return value != null && String(value).trim() !== '';
                            });

                            return (
                              <div
                                key={`${idx}-${row.case_no || row.sr_no || 'row'}`}
                                className="rounded-lg border border-slate-600/40 bg-slate-950/50 p-3 sm:p-4"
                              >
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="inline-flex items-center rounded-md border border-cyan-300/25 bg-cyan-500/10 px-2 py-1 text-[11px] font-semibold uppercase tracking-[0.12em] text-cyan-200">
                                    Row {idx + 1}
                                  </span>
                                  {row.case_no && (
                                    <span className="text-sm font-semibold text-slate-100 break-all">
                                      {String(row.case_no)}
                                    </span>
                                  )}
                                </div>

                                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                                  {rowEntries.map((column) => (
                                    <div
                                      key={column}
                                      className="rounded-lg border border-slate-700/40 bg-slate-900/60 px-3 py-2.5"
                                    >
                                      <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-400">
                                        {formatPreviewColumnLabel(column)}
                                      </div>
                                      <div className="mt-1 text-xs leading-5 text-slate-100 break-words">
                                        {String(row[column])}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {cacheStatus?.cachedAt && <p role="status" className="mt-4 rounded-xl border border-sky-400/20 bg-sky-500/5 p-3 text-sm text-sky-200">
            {cacheStatus.cacheStale ? 'Showing saved data while a court refresh is pending. ' : ''}Last updated: {new Date(cacheStatus.cachedAt).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' })} IST.
          </p>}
          {activeTile === 'mediation' && (
            <div className="mx-auto mt-8 max-w-3xl rounded-2xl border border-cyan-200/20 bg-slate-900/55 p-4 sm:mt-10 sm:p-6">
              <h2 className="text-base font-semibold uppercase tracking-[0.08em] text-cyan-100 sm:text-lg">
                Mediation Causelist
              </h2>
              <p className="mt-1 text-xs text-slate-300">
                In-app mediation lists for Allahabad and Lucknow with direct download buttons.
              </p>

              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={() => setMediationCity('allahabad')}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                    mediationCity === 'allahabad'
                      ? 'bg-cyan-600 text-white'
                      : 'border border-slate-400/40 text-slate-100 hover:border-cyan-300/70'
                  }`}
                >
                  Allahabad
                </button>
                <button
                  type="button"
                  onClick={() => setMediationCity('lucknow')}
                  className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                    mediationCity === 'lucknow'
                      ? 'bg-cyan-600 text-white'
                      : 'border border-slate-400/40 text-slate-100 hover:border-cyan-300/70'
                  }`}
                >
                  Lucknow
                </button>
              </div>

              <div className="mt-4 flex flex-wrap gap-3">
                <button
                  type="button"
                  onClick={loadMediationData}
                  className="inline-flex items-center gap-2 rounded-lg border border-cyan-400/35 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-cyan-100 transition-colors hover:bg-cyan-400/20 hover:border-cyan-300/70 disabled:opacity-60"
                  disabled={loadingMediation}
                >
                  <svg className={`h-4 w-4 ${loadingMediation ? 'animate-spin' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24" aria-hidden="true">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                  </svg>
                  {loadingMediation ? 'Connecting to court...' : 'Refresh latest lists'}
                </button>
              </div>

              <div className="mt-5 overflow-auto rounded-xl border border-slate-600/40">
                <table className="min-w-full text-left text-sm text-slate-100">
                  <thead className="bg-slate-800/90 text-slate-100">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Date</th>
                      <th className="px-3 py-2 font-semibold">List(s)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mediationRows.length === 0 && (
                      <tr>
                        <td colSpan={2} className="px-3 py-4 text-sm text-slate-300">
                          {loadingMediation
                            ? 'Connecting to the official court website for mediation lists...'
                            : 'No mediation rows available right now.'}
                        </td>
                      </tr>
                    )}
                    {mediationRows.map((row, index) => (
                      <tr key={`${row.date}-${index}`} className="border-t border-slate-700/50">
                        <td className="px-3 py-3 align-top">{row.date}</td>
                        <td className="px-3 py-3">
                          <div className="flex flex-wrap gap-2">
                            {row.lists.map((item) => (
                              <button
                                key={`${row.date}-${item.url}`}
                                type="button"
                                onClick={() => {
                                  void handleDownloadMediationFile(item.url);
                                }}
                                className="rounded-md bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500 disabled:opacity-60"
                                disabled={downloadingMediationUrl === item.url}
                              >
                                {downloadingMediationUrl === item.url
                                  ? `Downloading ${item.label} from court...`
                                  : `Download ${item.label}`}
                              </button>
                            ))}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {(error || info) && (
            <div className="mx-auto mt-6 max-w-3xl space-y-2">
              {error && (
                <CourtSourceError message={error} />
              )}
              {info && (
                <div className="rounded-lg border border-cyan-400/30 bg-cyan-900/25 px-3 py-2 text-sm text-cyan-100">
                  {info}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
