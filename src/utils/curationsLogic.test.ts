import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractYouTubeVideoId,
  detectMusicPlatform,
  parseMusicLink,
  calculateStayNights,
  summarizeCurationsForContext,
} from './curationsLogic';

test('extractYouTubeVideoId parses watch, youtu.be, music.youtube, shorts, and embed URLs', () => {
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s'),
    'dQw4w9WgXcQ'
  );
  assert.equal(
    extractYouTubeVideoId('https://youtu.be/jfKfPfyJRdk?si=abc123'),
    'jfKfPfyJRdk'
  );
  assert.equal(
    extractYouTubeVideoId('https://music.youtube.com/watch?v=5qap5aO4i9A&feature=share'),
    '5qap5aO4i9A'
  );
  assert.equal(
    extractYouTubeVideoId('https://www.youtube.com/shorts/abcdefghijk'),
    'abcdefghijk'
  );
  assert.equal(
    extractYouTubeVideoId('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT'),
    null
  );
});

test('parseMusicLink validates protocols, extracts YouTube thumbnails, and prepares Spotify oEmbed', () => {
  const empty = parseMusicLink('   ');
  assert.equal(empty.valid, false);
  assert.ok(empty.error);

  const unsafe = parseMusicLink('javascript:alert(1)');
  assert.equal(unsafe.valid, false);

  const yt = parseMusicLink('https://music.youtube.com/watch?v=jfKfPfyJRdk');
  assert.equal(yt.valid, true);
  assert.equal(yt.platform, 'YouTube Music');
  assert.equal(yt.videoId, 'jfKfPfyJRdk');
  assert.equal(yt.thumbnailUrl, 'https://img.youtube.com/vi/jfKfPfyJRdk/hqdefault.jpg');
  assert.equal(yt.needsSpotifyOembed, false);

  const sp = parseMusicLink('https://open.spotify.com/track/4cOdK2wGLETKBW3PvgPWqT');
  assert.equal(sp.valid, true);
  assert.equal(sp.platform, 'Spotify');
  assert.equal(sp.thumbnailUrl, '');
  assert.equal(sp.needsSpotifyOembed, true);
  assert.equal(
    sp.oembedUrl,
    'https://open.spotify.com/oembed?url=https%3A%2F%2Fopen.spotify.com%2Ftrack%2F4cOdK2wGLETKBW3PvgPWqT'
  );

  const sc = parseMusicLink('https://soundcloud.com/nils-frahm/says');
  assert.equal(sc.valid, true);
  assert.equal(sc.platform, 'SoundCloud');
  assert.equal(sc.thumbnailUrl, '');
  assert.equal(sc.fallbackTitle, 'Says');
  assert.equal(detectMusicPlatform('https://music.apple.com/us/album/example/123'), 'Apple Music');
});

test('calculateStayNights returns positive nights and null for invalid ranges', () => {
  assert.equal(calculateStayNights('2026-12-18', '2026-12-21'), 3);
  assert.equal(calculateStayNights('2026-12-21', '2026-12-21'), null);
  assert.equal(calculateStayNights('2026-12-24', '2026-12-20'), null);
  assert.equal(calculateStayNights('', '2026-12-21'), null);
});

test('summarizeCurationsForContext formats movies, theater plans, music lists, and hotel stays for AI', () => {
  const summary = summarizeCurationsForContext({
    movies: [
      { id: 'm1', title: 'Past Lives', status: 'watchlist', rating: 0, notes: 'Weekend watch' },
      { id: 'm2', title: 'In the Mood for Love', status: 'watched', rating: 5, notes: 'Masterpiece' },
    ],
    theaterPlans: [
      { id: 't1', movie: 'Nosferatu', theater: 'IFC Center', dateTime: '2026-12-12T20:00', notes: 'Row G' },
    ],
    musicLists: [{ id: 'pl1', name: 'Focus' }],
    musicItems: [
      {
        id: 'mu1',
        listId: 'pl1',
        title: 'Nils Frahm — Says',
        url: 'https://www.youtube.com/watch?v=dIwwjy4slI8',
        thumbnailUrl: 'https://img.youtube.com/vi/dIwwjy4slI8/hqdefault.jpg',
        mood: 'Deep Focus',
        platform: 'YouTube',
      },
    ],
    hotelPlans: [
      {
        id: 'h1',
        name: 'Aman Tokyo',
        location: 'Otemachi, Tokyo',
        checkIn: '2027-01-14',
        checkOut: '2027-01-18',
        budget: '$3,800',
        notes: 'High-floor suite requested',
        checklist: [
          { id: 'c1', text: 'Passport check', done: true },
          { id: 'c2', text: 'Airport transfer', done: false },
        ],
      },
    ],
  });

  assert.equal(summary.watchlist.length, 1);
  assert.equal(summary.watchlist[0].title, 'Past Lives');
  assert.equal(summary.watchedMovies[0].rating, 5);
  assert.equal(summary.theaterPlans[0].theater, 'IFC Center');
  assert.equal(summary.musicLists[0].name, 'Focus');
  assert.equal(summary.musicLists[0].tracks[0].title, 'Nils Frahm — Says');
  assert.equal(summary.hotelPlans[0].checklistProgress, '1/2');
});
