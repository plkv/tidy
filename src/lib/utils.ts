import { copy } from "../content";
import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";
export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
export async function responseJson<T>(response: Response): Promise<T> {
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error(copy.connectionError);
  try {
    return await response.json();
  } catch {
    throw new Error(copy.connectionError);
  }
}
export async function api<T>(url: string, options?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...options,
      headers: { "content-type": "application/json", ...options?.headers },
    });
  } catch {
    throw new Error(copy.connectionError);
  }
  // A finished session goes back to the sign-in page instead of leaving an
  // error the library cannot get past.
  if (response.status === 401 && !url.startsWith("/login")) {
    window.location.assign("/login");
    return new Promise<T>(() => {});
  }
  const data = await responseJson<T & { error?: string }>(response);
  if (!response.ok)
    // field names the input the server refused, so it can be shown there.
    throw Object.assign(new Error(data.error || copy.requestError), {
      field: (data as { field?: string }).field,
    });
  return data;
}
export function date(value: number | null) {
  return value
    ? new Intl.DateTimeFormat("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(value)
    : copy.never;
}
export function hostname(value: string) {
  return new URL(value).hostname.replace(/^www\./, "");
}
