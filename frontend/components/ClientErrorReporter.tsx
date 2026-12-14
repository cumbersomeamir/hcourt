"use client";

import { useEffect } from "react";

type ErrorPayload = {
  type: string;
  message: string;
  stack?: string;
  source?: string;
  lineno?: number;
  colno?: number;
  url: string;
  userAgent: string;
  timestamp: string;
  request?: {
    method?: string;
    url?: string;
    status?: number;
    statusText?: string;
    responseBody?: string;
  };
};

function getPath(value: string) {
  try {
    return new URL(value, window.location.origin).pathname;
  } catch {
    return value;
  }
}

function shouldReportFetch(requestUrl: string, status?: number) {
  const path = getPath(requestUrl);
  if (path.includes("/__monitor/client-error")) return false;
  if (path.startsWith("/_next/") || requestUrl.includes("_rsc=")) return false;
  if (!path.startsWith("/api/")) return false;
  return !status || status >= 500;
}

const NETWORK_RECHECK_DELAY_MS = 2000;

let pageUnloading = false;

// "Failed to fetch" with no HTTP response is usually the device, not the server:
// the phone went offline, the tab was in the background, or the page was closing.
// Mobile browsers also fire paused polling timers the moment a tab wakes up,
// before the network is back. Only treat it as a real outage when the page is
// visible and online and the same GET still fails a moment later.
function isClientSideNetworkDrop() {
  return pageUnloading || document.visibilityState === "hidden" || navigator.onLine === false;
}

async function networkErrorPersists(
  originalFetch: typeof window.fetch,
  requestUrl: string,
  requestMethod: string
) {
  if (isClientSideNetworkDrop()) return false;
  if (requestMethod.toUpperCase() !== "GET") return true;
  await new Promise((resolve) => setTimeout(resolve, NETWORK_RECHECK_DELAY_MS));
  if (isClientSideNetworkDrop()) return false;
  try {
    await originalFetch(requestUrl, { method: "GET", cache: "no-store" });
    return false;
  } catch {
    return !isClientSideNetworkDrop();
  }
}

function postClientError(payload: ErrorPayload) {
  if (payload.url.includes("/__monitor/client-error")) return;
  const body = JSON.stringify(payload);
  if (navigator.sendBeacon) {
    navigator.sendBeacon("/__monitor/client-error", new Blob([body], { type: "application/json" }));
    return;
  }

  fetch("/__monitor/client-error", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body,
    keepalive: true,
  }).catch(() => {});
}

function normalizeReason(reason: unknown) {
  if (reason instanceof Error) {
    return { message: reason.message, stack: reason.stack };
  }
  if (typeof reason === "string") return { message: reason };
  return { message: JSON.stringify(reason) };
}

export default function ClientErrorReporter() {
  useEffect(() => {
    const originalFetch = window.fetch.bind(window);
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl = typeof input === "string" || input instanceof URL ? String(input) : input.url;
      const requestMethod =
        init?.method || (typeof input !== "string" && !(input instanceof URL) ? input.method : "GET");

      try {
        const response = await originalFetch(input, init);
        if (response.status >= 500 && shouldReportFetch(requestUrl, response.status)) {
          let responseBody = "";
          try {
            responseBody = (await response.clone().text()).slice(0, 4000);
          } catch {
            responseBody = "(response body unavailable)";
          }

          postClientError({
            type: "fetch-5xx",
            message: `Fetch failed with HTTP ${response.status}: ${requestUrl}`,
            url: window.location.href,
            userAgent: navigator.userAgent,
            timestamp: new Date().toISOString(),
            request: {
              method: requestMethod,
              url: requestUrl,
              status: response.status,
              statusText: response.statusText,
              responseBody,
            },
          });
        }
        return response;
      } catch (error) {
        const signal = init?.signal || (input instanceof Request ? input.signal : undefined);
        if (signal?.aborted && error instanceof Error && error.name === "AbortError") throw error;
        const reason = normalizeReason(error);
        if (shouldReportFetch(requestUrl)) {
          const pageUrl = window.location.href;
          const failedAt = new Date().toISOString();
          void networkErrorPersists(originalFetch, requestUrl, requestMethod).then((persists) => {
            if (!persists) return;
            postClientError({
              type: "fetch-network-error",
              message: `Fetch network error: ${requestUrl}`,
              stack: reason.stack,
              url: pageUrl,
              userAgent: navigator.userAgent,
              timestamp: failedAt,
              request: {
                method: requestMethod,
                url: requestUrl,
                responseBody: reason.message,
              },
            });
          });
        }
        throw error;
      }
    };

    const onError = (event: ErrorEvent) => {
      postClientError({
        type: "error",
        message: event.message || "Unhandled browser error",
        stack: event.error?.stack,
        source: event.filename,
        lineno: event.lineno,
        colno: event.colno,
        url: window.location.href,
        userAgent: navigator.userAgent,
        timestamp: new Date().toISOString(),
      });
    };

    const onUnhandledRejection = (event: PromiseRejectionEvent) => {
      const reason = normalizeReason(event.reason);
      postClientError({
        type: "unhandledrejection",
        message: reason.message || "Unhandled promise rejection",
        stack: reason.stack,
        url: window.location.href,
        userAgent: navigator.userAgent,
        timestamp: new Date().toISOString(),
      });
    };

    const onPageHide = () => {
      pageUnloading = true;
    };
    const onPageShow = () => {
      pageUnloading = false;
    };

    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onUnhandledRejection);
    window.addEventListener("pagehide", onPageHide);
    window.addEventListener("pageshow", onPageShow);

    return () => {
      window.fetch = originalFetch;
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onUnhandledRejection);
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  return null;
}
