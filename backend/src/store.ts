import crypto from "node:crypto";
import { Firestore, Timestamp } from "@google-cloud/firestore";
import type { TokenSet } from "./auth.js";
import { normalizePairCode } from "./http.js";

export type PlaylistItem = {
  id: string;
  type: "photo" | "video";
  mime: string;
  filename: string;
};

export type SlideshowConfig = {
  photoDwellSeconds: number;
  shuffle: boolean;
};

export type UserRecord = {
  email?: string;
  name?: string;
  refreshToken: string;
  accessToken: string;
  expiresAt: number;
  updatedAt: Timestamp;
};

export type PlaylistRecord = {
  pickerSessionId: string;
  items: PlaylistItem[];
  config: SlideshowConfig;
  updatedAt: Timestamp;
};

export type PairingRecord = {
  code: string;
  status: "pending" | "linked" | "expired";
  userId?: string;
  deviceToken?: string;
  createdAt: Timestamp;
  expiresAt: Timestamp;
};

export type DeviceRecord = {
  userId: string;
  createdAt: Timestamp;
};

export const DEFAULT_CONFIG: SlideshowConfig = {
  photoDwellSeconds: 7,
  shuffle: true,
};

export class Store {
  private db: Firestore;

  constructor(projectIdOrDb: string | Firestore) {
    this.db =
      typeof projectIdOrDb === "string"
        ? new Firestore({ projectId: projectIdOrDb })
        : projectIdOrDb;
  }

  async upsertUser(
    userId: string,
    profile: { email?: string; name?: string },
    tokens: TokenSet,
  ): Promise<void> {
    if (!tokens.refreshToken) {
      // Keep existing refresh token if Google omitted it on re-consent.
      const existing = await this.db.collection("users").doc(userId).get();
      const prev = existing.data() as UserRecord | undefined;
      if (!prev?.refreshToken) {
        throw new Error("No refresh token available to persist for user.");
      }
      tokens = { ...tokens, refreshToken: prev.refreshToken };
    }

    const record: UserRecord = {
      email: profile.email,
      name: profile.name,
      refreshToken: tokens.refreshToken!,
      accessToken: tokens.accessToken,
      expiresAt: tokens.expiresAt,
      updatedAt: Timestamp.now(),
    };
    await this.db.collection("users").doc(userId).set(record, { merge: true });
  }

  async getUser(userId: string): Promise<UserRecord | null> {
    const snap = await this.db.collection("users").doc(userId).get();
    return snap.exists ? (snap.data() as UserRecord) : null;
  }

  async savePlaylist(
    userId: string,
    pickerSessionId: string,
    items: PlaylistItem[],
    config: SlideshowConfig = DEFAULT_CONFIG,
  ): Promise<void> {
    const record: PlaylistRecord = {
      pickerSessionId,
      items,
      config,
      updatedAt: Timestamp.now(),
    };
    await this.db.collection("playlists").doc(userId).set(record);
  }

  async getPlaylist(userId: string): Promise<PlaylistRecord | null> {
    const snap = await this.db.collection("playlists").doc(userId).get();
    return snap.exists ? (snap.data() as PlaylistRecord) : null;
  }

  async startPairing(ttlMinutes = 10): Promise<{ code: string; expiresAt: Date }> {
    const code = generatePairCode();
    const expiresAt = new Date(Date.now() + ttlMinutes * 60_000);
    const record: PairingRecord = {
      code,
      status: "pending",
      createdAt: Timestamp.now(),
      expiresAt: Timestamp.fromDate(expiresAt),
    };
    await this.db.collection("pairings").doc(code).set(record);
    return { code, expiresAt };
  }

  async getPairing(code: string): Promise<PairingRecord | null> {
    const snap = await this.db.collection("pairings").doc(normalizePairCode(code)).get();
    if (!snap.exists) {
      return null;
    }
    const record = snap.data() as PairingRecord;
    if (
      record.status === "pending" &&
      record.expiresAt.toMillis() < Date.now()
    ) {
      await snap.ref.set({ status: "expired" }, { merge: true });
      return { ...record, status: "expired" };
    }
    return record;
  }

  async claimPairing(
    code: string,
    userId: string,
  ): Promise<{ deviceToken: string }> {
    const normalized = normalizePairCode(code);
    const ref = this.db.collection("pairings").doc(normalized);
    const deviceToken = crypto.randomBytes(24).toString("hex");

    await this.db.runTransaction(async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists) {
        throw new Error("Unknown pairing code");
      }
      const record = snap.data() as PairingRecord;
      if (record.status === "expired" || record.expiresAt.toMillis() < Date.now()) {
        throw new Error("Pairing code expired");
      }
      if (record.status === "linked") {
        throw new Error("Pairing code already used");
      }
      tx.set(
        ref,
        {
          status: "linked",
          userId,
          deviceToken,
        },
        { merge: true },
      );
      tx.set(this.db.collection("devices").doc(deviceToken), {
        userId,
        createdAt: Timestamp.now(),
      } satisfies DeviceRecord);
    });

    return { deviceToken };
  }

  async getDevice(deviceToken: string): Promise<DeviceRecord | null> {
    const snap = await this.db.collection("devices").doc(deviceToken).get();
    return snap.exists ? (snap.data() as DeviceRecord) : null;
  }
}

export function generatePairCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = crypto.randomBytes(6);
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += alphabet[bytes[i]! % alphabet.length];
  }
  return code;
}

export function toPlaylistItem(raw: {
  id: string;
  type?: string;
  mediaFile?: { mimeType?: string; filename?: string };
}): PlaylistItem {
  const mime = raw.mediaFile?.mimeType ?? "application/octet-stream";
  const isVideo = raw.type === "VIDEO" || mime.startsWith("video/");
  return {
    id: raw.id,
    type: isVideo ? "video" : "photo",
    mime,
    filename: raw.mediaFile?.filename ?? raw.id,
  };
}
