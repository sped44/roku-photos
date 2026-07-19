export type PickingSession = {
  id: string;
  pickerUri: string;
  mediaItemsSet?: boolean;
  pollingConfig?: {
    pollInterval?: string;
    timeoutIn?: string;
  };
};

export type PickedMediaItem = {
  id: string;
  createTime?: string;
  type?: string;
  mediaFile?: {
    baseUrl?: string;
    mimeType?: string;
    filename?: string;
    mediaFileMetadata?: {
      width?: number;
      height?: number;
      video?: {
        status?: string;
      };
    };
  };
};

const PICKER = "https://photospicker.googleapis.com/v1";

async function pickerFetch(
  accessToken: string,
  path: string,
  init?: RequestInit,
): Promise<Response> {
  return fetch(`${PICKER}${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      ...(init?.headers ?? {}),
    },
  });
}

export async function createSession(
  accessToken: string,
): Promise<PickingSession> {
  const res = await pickerFetch(accessToken, "/sessions", { method: "POST" });
  if (!res.ok) {
    throw new Error(`sessions.create failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as PickingSession;
}

export async function getSession(
  accessToken: string,
  sessionId: string,
): Promise<PickingSession> {
  const res = await pickerFetch(
    accessToken,
    `/sessions/${encodeURIComponent(sessionId)}`,
  );
  if (!res.ok) {
    throw new Error(`sessions.get failed: ${res.status} ${await res.text()}`);
  }
  return (await res.json()) as PickingSession;
}

export async function listMediaItems(
  accessToken: string,
  sessionId: string,
): Promise<PickedMediaItem[]> {
  const items: PickedMediaItem[] = [];
  let pageToken: string | undefined;

  do {
    const params = new URLSearchParams({
      sessionId,
      pageSize: "100",
    });
    if (pageToken) {
      params.set("pageToken", pageToken);
    }

    const res = await pickerFetch(accessToken, `/mediaItems?${params}`);
    if (!res.ok) {
      throw new Error(
        `mediaItems.list failed: ${res.status} ${await res.text()}`,
      );
    }
    const json = (await res.json()) as {
      mediaItems?: PickedMediaItem[];
      nextPageToken?: string;
    };
    items.push(...(json.mediaItems ?? []));
    pageToken = json.nextPageToken;
  } while (pageToken);

  return items;
}

/** Parse Google duration strings like "5s" or "1.5s" into ms. */
export function durationToMs(value: string | undefined, fallbackMs: number): number {
  if (!value) {
    return fallbackMs;
  }
  const match = /^(\d+(?:\.\d+)?)s$/.exec(value.trim());
  if (!match) {
    return fallbackMs;
  }
  return Math.max(500, Number(match[1]) * 1000);
}
