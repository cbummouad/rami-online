import type { LeaderboardEntry, MatchHistoryItem, User } from './types';

const TOKEN_KEY = 'rami_auth_token';

export function getStoredToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setStoredToken(token: string | null) {
  if (token) {
    localStorage.setItem(TOKEN_KEY, token);
  } else {
    localStorage.removeItem(TOKEN_KEY);
  }
}

async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options.headers as Record<string, string>) || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(path, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data as T;
}

export async function registerUser(payload: {
  username: string;
  displayName: string;
  password: string;
  avatarColor: string;
}): Promise<{ token: string; user: User }> {
  const res = await request<{ token: string; user: User }>('/api/auth/register', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setStoredToken(res.token);
  return res;
}

export async function loginUser(payload: {
  username: string;
  password: string;
}): Promise<{ token: string; user: User }> {
  const res = await request<{ token: string; user: User }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
  setStoredToken(res.token);
  return res;
}

export async function logoutUser(): Promise<void> {
  try {
    await request('/api/auth/logout', { method: 'POST' });
  } finally {
    setStoredToken(null);
  }
}

export async function fetchMe(): Promise<User> {
  const res = await request<{ user: User }>('/api/auth/me');
  return res.user;
}

export async function updateProfile(payload: {
  displayName: string;
  avatarColor: string;
}): Promise<User> {
  const res = await request<{ user: User }>('/api/auth/profile', {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
  return res.user;
}

export async function fetchMatchHistory(): Promise<MatchHistoryItem[]> {
  const res = await request<{ matches: MatchHistoryItem[] }>('/api/matches/history');
  return res.matches;
}

export async function fetchLeaderboard(): Promise<LeaderboardEntry[]> {
  const res = await request<{ leaderboard: LeaderboardEntry[] }>('/api/matches/leaderboard');
  return res.leaderboard;
}
