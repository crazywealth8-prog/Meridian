export type MusicPlatform =
  | 'YouTube Music'
  | 'YouTube'
  | 'Spotify'
  | 'SoundCloud'
  | 'Apple Music'
  | 'Bandcamp'
  | 'Link';

export interface ParsedMusicLink {
  valid: boolean;
  url: string;
  platform: MusicPlatform;
  videoId: string | null;
  thumbnailUrl: string;
  needsSpotifyOembed: boolean;
  oembedUrl: string | null;
  fallbackTitle: string;
  error?: string;
}

export interface CurationMovie {
  id: string;
  title: string;
  status: 'watchlist' | 'watched';
  rating: number;
  notes?: string;
}

export interface CurationTheaterPlan {
  id: string;
  movie: string;
  theater: string;
  dateTime: string;
  notes?: string;
}

export interface CurationMusicList {
  id: string;
  name: string;
}

export interface CurationMusicItem {
  id: string;
  listId: string;
  title: string;
  url: string;
  thumbnailUrl: string;
  mood: string;
  platform: string;
}

export interface CurationChecklistItem {
  id: string;
  text: string;
  done: boolean;
}

export interface CurationHotelPlan {
  id: string;
  name: string;
  location: string;
  checkIn: string;
  checkOut: string;
  budget: string;
  notes?: string;
  checklist: CurationChecklistItem[];
}

export interface CurationsState {
  movies: CurationMovie[];
  theaterPlans: CurationTheaterPlan[];
  musicLists: CurationMusicList[];
  musicItems: CurationMusicItem[];
  hotelPlans: CurationHotelPlan[];
}

const YOUTUBE_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Extracts an 11-character YouTube video ID from standard YouTube,
 * YouTube Music, short youtu.be, shorts, or embed URLs.
 */
export function extractYouTubeVideoId(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();

  if (host === 'youtu.be') {
    const id = parsed.pathname.split('/').filter(Boolean)[0] || '';
    return YOUTUBE_ID_RE.test(id) ? id : null;
  }

  if (
    host === 'youtube.com' ||
    host === 'm.youtube.com' ||
    host === 'music.youtube.com'
  ) {
    const vParam = parsed.searchParams.get('v') || '';
    if (YOUTUBE_ID_RE.test(vParam)) return vParam;

    const parts = parsed.pathname.split('/').filter(Boolean);
    if (
      parts.length >= 2 &&
      (parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live')
    ) {
      const candidate = parts[1];
      if (YOUTUBE_ID_RE.test(candidate)) return candidate;
    }
  }

  return null;
}

export function detectMusicPlatform(rawUrl: string): MusicPlatform {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return 'Link';
  }
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  if (host === 'music.youtube.com') return 'YouTube Music';
  if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtu.be') {
    return 'YouTube';
  }
  if (host === 'open.spotify.com' || host === 'play.spotify.com' || host === 'spotify.com') {
    return 'Spotify';
  }
  if (host === 'soundcloud.com' || host.endsWith('.soundcloud.com')) {
    return 'SoundCloud';
  }
  if (host === 'music.apple.com') return 'Apple Music';
  if (host === 'bandcamp.com' || host.endsWith('.bandcamp.com')) {
    return 'Bandcamp';
  }
  return 'Link';
}

export function buildFallbackTitleFromUrl(url: URL, platform: MusicPlatform): string {
  const segments = url.pathname
    .split('/')
    .filter(Boolean)
    .map((s) => {
      try {
        return decodeURIComponent(s);
      } catch {
        return s;
      }
    });
  const last = segments[segments.length - 1];
  if (last && !/^(watch|track|album|playlist|episode)$/i.test(last) && last.length <= 48) {
    const cleaned = last.replace(/[-_]+/g, ' ').trim();
    if (cleaned && !/^[A-Za-z0-9]{18,}$/.test(cleaned)) {
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    }
  }
  const hostLabel = url.hostname.replace(/^www\./, '');
  return platform === 'Link' ? hostLabel : `${platform} Selection`;
}

export function parseMusicLink(rawInput: string): ParsedMusicLink {
  const trimmed = (rawInput || '').trim();
  if (!trimmed) {
    return {
      valid: false,
      url: '',
      platform: 'Link',
      videoId: null,
      thumbnailUrl: '',
      needsSpotifyOembed: false,
      oembedUrl: null,
      fallbackTitle: '',
      error: 'A valid music URL (YouTube, Spotify, SoundCloud, etc.) is required.',
    };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return {
      valid: false,
      url: '',
      platform: 'Link',
      videoId: null,
      thumbnailUrl: '',
      needsSpotifyOembed: false,
      oembedUrl: null,
      fallbackTitle: '',
      error: 'Enter a complete URL starting with https:// or http://.',
    };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return {
      valid: false,
      url: '',
      platform: 'Link',
      videoId: null,
      thumbnailUrl: '',
      needsSpotifyOembed: false,
      oembedUrl: null,
      fallbackTitle: '',
      error: 'Only http:// and https:// music links are supported.',
    };
  }

  const normalizedUrl = parsed.toString();
  const platform = detectMusicPlatform(normalizedUrl);
  const videoId = extractYouTubeVideoId(normalizedUrl);
  const thumbnailUrl = videoId
    ? `https://img.youtube.com/vi/${videoId}/hqdefault.jpg`
    : '';
  const host = parsed.hostname.replace(/^www\./, '').toLowerCase();
  const needsSpotifyOembed = host === 'open.spotify.com';
  const oembedUrl = needsSpotifyOembed
    ? `https://open.spotify.com/oembed?url=${encodeURIComponent(normalizedUrl)}`
    : null;

  return {
    valid: true,
    url: normalizedUrl,
    platform,
    videoId,
    thumbnailUrl,
    needsSpotifyOembed,
    oembedUrl,
    fallbackTitle: buildFallbackTitleFromUrl(parsed, platform),
  };
}

export function calculateStayNights(checkIn: string, checkOut: string): number | null {
  if (!checkIn || !checkOut) return null;
  const start = Date.parse(`${checkIn}T12:00:00Z`);
  const end = Date.parse(`${checkOut}T12:00:00Z`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return null;
  const diffDays = Math.round((end - start) / (24 * 60 * 60 * 1000));
  return diffDays > 0 ? diffDays : null;
}

export function summarizeCurationsForContext(curations: CurationsState | undefined) {
  if (!curations) {
    return {
      watchlist: [],
      watchedMovies: [],
      theaterPlans: [],
      musicLists: [],
      hotelPlans: [],
    };
  }

  const movies = Array.isArray(curations.movies) ? curations.movies : [];
  const watchlist = movies
    .filter((m) => m.status === 'watchlist')
    .slice(0, 12)
    .map((m) => ({ title: m.title, rating: m.rating || 0, notes: m.notes || '' }));
  const watchedMovies = movies
    .filter((m) => m.status === 'watched')
    .slice(0, 12)
    .map((m) => ({ title: m.title, rating: m.rating || 0, notes: m.notes || '' }));

  const theaterPlans = (Array.isArray(curations.theaterPlans) ? curations.theaterPlans : [])
    .slice(0, 8)
    .map((t) => ({
      movie: t.movie,
      theater: t.theater,
      dateTime: t.dateTime,
      notes: t.notes || '',
    }));

  const lists = Array.isArray(curations.musicLists) ? curations.musicLists : [];
  const items = Array.isArray(curations.musicItems) ? curations.musicItems : [];
  const musicLists = lists.slice(0, 10).map((list) => ({
    name: list.name,
    tracks: items
      .filter((item) => item.listId === list.id)
      .slice(0, 10)
      .map((item) => ({
        title: item.title,
        mood: item.mood,
        platform: item.platform,
      })),
  }));

  const hotelPlans = (Array.isArray(curations.hotelPlans) ? curations.hotelPlans : [])
    .slice(0, 8)
    .map((h) => ({
      name: h.name,
      location: h.location,
      checkIn: h.checkIn,
      checkOut: h.checkOut,
      budget: h.budget,
      notes: h.notes || '',
      checklistProgress: `${(h.checklist || []).filter((c) => c.done).length}/${(h.checklist || []).length}`,
    }));

  return {
    watchlist,
    watchedMovies,
    theaterPlans,
    musicLists,
    hotelPlans,
  };
}
