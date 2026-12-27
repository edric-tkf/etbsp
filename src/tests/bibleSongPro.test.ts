import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import {
  buildSingleVerseSlidePayload,
  getBookAutocompleteSuggestions,
  parseBibleCSV,
  parseBibleJSON,
  parseBibleReference,
  parseBibleXML,
  sanitizeBibleTranslation,
  sortBibleBooks,
  sortTranslationsNltFirstNivSecond,
} from '../utils/bibleEngine';
import {
  computeSongSlides,
  describeLyricCursorLocation,
  findSlideLocationInRawText,
  getSongCategory,
  insertLyricBreakAtLocation,
  parseSongTXT,
  partitionSongsByCategory,
  songToRawText,
  sortSongsAlphabetically,
} from '../utils/songEngine';
import {
  createBackupFile,
  mergeBackupData,
  replaceBackupData,
  validateBackupFile,
} from '../utils/backupEngine';
import { normalizeFontFamilyName } from '../utils/fontEngine';
import {
  DEFAULT_DISPLAY_SETTINGS,
  DEFAULT_THEME_SETTINGS,
  DEFAULT_USER_PREFERENCES,
  SEED_BIBLE_TRANSLATIONS,
  SEED_SONGS,
  normalizeDisplaySettings,
} from '../data/seedData';
import { PresentationSyncClient } from '../utils/syncEngine';
import type { BibleTranslation, Song } from '../types/models';

const sampleNlt: BibleTranslation = {
  id: 'nlt',
  name: 'New Living Translation',
  abbreviation: 'NLT',
  language: 'English',
  isUserImported: true,
  books: [
    {
      name: 'Genesis',
      order: 1,
      chapters: [
        {
          number: 1,
          verses: [
            { number: 1, text: 'In the beginning God created the heavens and the earth.' },
          ],
        },
      ],
    },
    {
      name: 'John',
      order: 43,
      chapters: [
        {
          number: 3,
          verses: [
            { number: 16, text: 'For this is how God loved the world.' },
          ],
        },
      ],
    },
  ],
};

const sampleNiv: BibleTranslation = {
  id: 'niv',
  name: 'New International Version',
  abbreviation: 'NIV',
  language: 'English',
  isUserImported: true,
  books: [
    {
      name: 'John',
      order: 43,
      chapters: [
        {
          number: 3,
          verses: [
            { number: 16, text: 'For God so loved the world that he gave his one and only Son.' },
          ],
        },
      ],
    },
  ],
};

const sampleSong: Song = {
  id: 'song_abide',
  title: 'Abide',
  rawText: '[Verse 1]\nFor my waking breath\nFor my daily bread\n\n[Chorus]\nI depend on You\nI depend on You',
  sections: [
    {
      id: 'sec-1',
      type: 'verse',
      title: 'Verse 1',
      lyrics: ['For my waking breath', 'For my daily bread'],
    },
    {
      id: 'sec-2',
      type: 'chorus',
      title: 'Chorus',
      lyrics: ['I depend on You', 'I depend on You'],
    },
  ],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

describe('Seed Policy & Empty Initial Library', () => {
  it('ships with zero placeholder songs or placeholder Bible versions', () => {
    expect(SEED_BIBLE_TRANSLATIONS).toHaveLength(0);
    expect(SEED_SONGS).toHaveLength(0);
  });
});

describe('Bible Reference Parsing, Sanitization & Ordering', () => {
  it('places NLT first and NIV second', () => {
    const sorted = sortTranslationsNltFirstNivSecond([sampleNiv, sampleNlt]);
    expect(sorted[0].abbreviation).toBe('NLT');
    expect(sorted[1].abbreviation).toBe('NIV');
  });

  it('parses abbreviated and full Bible references cleanly', () => {
    expect(parseBibleReference('Gen 1:1')).toEqual({
      book: 'Genesis',
      chapter: 1,
      verse: 1,
      hasExplicitVerse: true,
    });
    expect(parseBibleReference('John 3:16')).toEqual({
      book: 'John',
      chapter: 3,
      verse: 16,
      hasExplicitVerse: true,
    });
    expect(parseBibleReference('1 Cor 13:4')).toEqual({
      book: '1 Corinthians',
      chapter: 13,
      verse: 4,
      hasExplicitVerse: true,
    });
    expect(parseBibleReference('Psalm 23')).toEqual({
      book: 'Psalms',
      chapter: 23,
      verse: 1,
      hasExplicitVerse: false,
    });
  });

  it('generates autocomplete suggestions for partial references', () => {
    const suggestions = getBookAutocompleteSuggestions('Gen 1');
    expect(suggestions[0]).toBe('Genesis 1:1');
  });

  it('strictly builds single-verse slide payload without dual Bible fields', () => {
    const single = buildSingleVerseSlidePayload(sampleNlt, 'Genesis', 1, 1);
    expect(single).not.toBeNull();
    expect(single?.verse).toBe(1);
    expect(single?.text).toContain('In the beginning');
    expect((single as any).dualEnabled).toBeUndefined();
  });

  it('strips any file path or re-extraction metadata when sanitizing translations', () => {
    const dirty = {
      ...sampleNlt,
      filePath: '/Users/church/bibles/nlt.xml',
      sourcePath: 'C:\\Bibles\\nlt.xml',
      rawContent: '<bible>...</bible>',
    } as BibleTranslation & Record<string, unknown>;

    const clean = sanitizeBibleTranslation(dirty);
    expect((clean as any).filePath).toBeUndefined();
    expect((clean as any).sourcePath).toBeUndefined();
    expect((clean as any).rawContent).toBeUndefined();
    expect(clean.books).toHaveLength(2);
  });
});

describe('Bible Importers (XML, JSON, CSV)', () => {
  it('imports Bible XML files accurately', () => {
    const xml = `<bible translation="Berean Standard Bible" abbreviation="BSB" language="English">
      <book name="Genesis">
        <chapter number="1">
          <verse number="1">In the beginning God created the heavens and the earth.</verse>
          <verse number="2">Now the earth was formless and void.</verse>
        </chapter>
      </book>
    </bible>`;
    const result = parseBibleXML(xml);
    expect(result.errors).toHaveLength(0);
    expect(result.translation.name).toBe('Berean Standard Bible');
    expect(result.translation.abbreviation).toBe('BSB');
    expect(result.stats).toEqual({ bookCount: 1, chapterCount: 1, verseCount: 2 });
  });

  it('imports Bible JSON files matching the required schema', () => {
    const json = JSON.stringify({
      translation: 'Example Translation',
      abbreviation: 'EXT',
      language: 'English',
      books: [
        {
          name: 'Genesis',
          chapters: [
            {
              number: 1,
              verses: [{ number: 1, text: 'In the beginning...' }],
            },
          ],
        },
      ],
    });
    const result = parseBibleJSON(json);
    expect(result.errors).toHaveLength(0);
    expect(result.translation.abbreviation).toBe('EXT');
    expect(result.stats.verseCount).toBe(1);
  });

  it('imports Bible CSV files accurately', () => {
    const csv = `Translation,Book,Chapter,Verse,Text
World English Bible,John,3,16,"For God so loved the world..."`;
    const result = parseBibleCSV(csv);
    expect(result.errors).toHaveLength(0);
    expect(result.translation.books[0].name).toBe('John');
    expect(result.stats.verseCount).toBe(1);
  });
});

describe('Single-Field Song Parsing, 2-Line Slides & Alphabetical Sorting', () => {
  it('parses bracketed section format including arbitrary tags like [PRE CHORUS] into 2-line slides', () => {
    const txt = `[Verse 1]
Line one
Line two
Line three
Line four

[PRE CHORUS]
Pre chorus one
Pre chorus two

[Chorus]
Chorus one
Chorus two`;
    const parsed = parseSongTXT(txt, { title: 'Test Song' });
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.song.sections).toHaveLength(3);
    expect(parsed.song.sections[1].type).toBe('pre-chorus');
    const slides = computeSongSlides(parsed.song);
    expect(slides).toHaveLength(4);
    expect(slides[0].lines).toEqual(['Line one', 'Line two']);
    expect(slides[1].lines).toEqual(['Line three', 'Line four']);
    expect(slides[2].lines).toEqual(['Pre chorus one', 'Pre chorus two']);
    expect(slides[3].lines).toEqual(['Chorus one', 'Chorus two']);
  });

  it('starts a new slide on intentional blank lines within a section without merging across the break', () => {
    const txt = `[Verse 1]
A
B
C

D
E
F`;
    const parsed = parseSongTXT(txt, { title: 'Break Test' });
    expect(parsed.errors).toHaveLength(0);
    expect(parsed.song.sections).toHaveLength(1);
    const slides = computeSongSlides(parsed.song);
    expect(slides.map((s) => s.lines)).toEqual([
      ['A', 'B'],
      ['C'],
      ['D', 'E'],
      ['F'],
    ]);
    expect(songToRawText(parsed.song)).toContain('C\n\nD');
  });

  it('reconstructs raw editable text via songToRawText', () => {
    const raw = songToRawText(sampleSong);
    expect(raw).toContain('[Verse 1]');
    expect(raw).toContain('[Chorus]');
  });

  it('sorts songs alphabetically by title', () => {
    const sorted = sortSongsAlphabetically([
      { ...sampleSong, id: '3', title: 'Way Maker' },
      { ...sampleSong, id: '1', title: 'Abide' },
      { ...sampleSong, id: '2', title: 'Goodness of God' },
    ]);
    expect(sorted.map((s) => s.title)).toEqual(['Abide', 'Goodness of God', 'Way Maker']);
  });
});

describe('Backup Export, Validation & Legacy Bible Song Pro Compatibility', () => {
  it('creates, validates, merges, and replaces ET BSP backups without requiring setlists', () => {
    const backup = createBackupFile({
      songs: [sampleSong],
      bibleTranslations: [sampleNlt],
      customFonts: [{ id: 'f1', name: 'Geist Bold', dataUrl: 'data:font/ttf;base64,AAAA' }],
      settings: DEFAULT_DISPLAY_SETTINGS,
      themes: DEFAULT_THEME_SETTINGS,
      preferences: DEFAULT_USER_PREFERENCES,
    });
    expect(backup.app).toBe('ET BSP');
    expect(backup.schemaVersion).toBe(1);

    const validated = validateBackupFile(JSON.stringify(backup));
    expect(validated.valid).toBe(true);
    expect(validated.preview?.songCount).toBe(1);
    expect(validated.preview?.translationCount).toBe(1);
    expect(validated.preview?.fontCount).toBe(1);

    const invalid = validateBackupFile('{"app":"OtherApp"}');
    expect(invalid.valid).toBe(false);

    const extraSong: Song = { ...sampleSong, id: 'song-extra', title: 'Blessed Assurance' };
    const existingBundle = {
      songs: [sampleSong],
      bibleTranslations: [sampleNlt],
      customFonts: [],
      settings: DEFAULT_DISPLAY_SETTINGS,
      themes: DEFAULT_THEME_SETTINGS,
      preferences: DEFAULT_USER_PREFERENCES,
    };

    const merged = mergeBackupData(existingBundle, { ...backup, songs: [extraSong] });
    expect(merged.songs.map((s) => s.title)).toEqual(['Abide', 'Blessed Assurance']);

    const replaced = replaceBackupData(existingBundle, { ...backup, songs: [extraSong] });
    expect(replaced.songs).toHaveLength(1);
    expect(replaced.songs[0].id).toBe('song-extra');
  });

  it('imports legacy BibleSongPro backup shape (backupVersion + data.{songs, bibles, customFonts, settings})', () => {
    const legacyPayload = {
      app: 'Bible Song Pro',
      backupVersion: 1,
      exportedAt: '2026-07-16T18:47:00.000Z',
      data: {
        songs: [
          {
            id: 'song_abide_fyxbzp',
            title: 'Abide',
            text: '',
            normalizedLines: [
              '[Verse 1]',
              'For my waking breath for my daily bread',
              '',
              '[Chorus]',
              "You're the way the truth and the life",
              '',
              '[Tag]',
              'I depend on You',
            ],
          },
        ],
        bibles: [
          {
            id: 'English NLT',
            name: 'English NLT',
            filePath: 'C:/should/not/persist.xml',
            parsedData: [
              {
                title: 'Genesis 1',
                book: 'Genesis',
                chapter: 1,
                content: '[Genesis 1]\n1 In the beginning God created the heavens and the earth.',
              },
            ],
          },
        ],
        customFonts: [
          { id: 'font_1', name: 'Geist-Bold', dataUrl: 'data:font/ttf;base64,AAE=' },
        ],
        settings: {
          fontFamily: "'Geist-Bold',sans-serif",
          ltAnchorMode: 'top',
          refBgColor: '#facc15',
          refColor: '#11141a',
        },
      },
    };

    const res = validateBackupFile(JSON.stringify(legacyPayload));
    expect(res.valid).toBe(true);
    expect(res.errors).toHaveLength(0);
    expect(res.backup?.songs).toHaveLength(1);
    expect(res.backup?.songs[0].sections).toHaveLength(3);
    expect(res.backup?.bibleTranslations).toHaveLength(1);
    expect(res.backup?.bibleTranslations[0].abbreviation).toBe('NLT');
    expect((res.backup?.bibleTranslations[0] as any).filePath).toBeUndefined();
    expect(res.backup?.customFonts).toHaveLength(1);
    expect(res.backup?.settings?.fontFamily).toBe('Geist-Bold');
    expect(res.backup?.settings?.lowerThirdPosition).toBe('top');
  });

  it('validates the bundled real backup file without errors', () => {
    const sampleBackupPath = path.resolve(
      process.cwd(),
      'public/assets/aistudio/BibleSongPro_Backup_2026-07-16_1847_9a90475a.json'
    );
    if (fs.existsSync(sampleBackupPath)) {
      const raw = fs.readFileSync(sampleBackupPath, 'utf8');
      const res = validateBackupFile(raw);
      expect(res.valid).toBe(true);
      expect(res.errors).toHaveLength(0);
      expect(res.backup?.songs.length).toBeGreaterThan(0);
      expect(res.backup?.bibleTranslations.length).toBeGreaterThan(0);
    }
  });
});

describe('Font Engine & Panel/Display Sync', () => {
  it('normalizes CSS font-family strings cleanly', () => {
    expect(normalizeFontFamilyName("'Geist-Bold',sans-serif")).toBe('Geist-Bold');
    expect(normalizeFontFamilyName('"Plus Jakarta Sans"')).toBe('Plus Jakarta Sans');
  });

  it('synchronizes presentation and custom fonts updates via BroadcastChannel', () => {
    const channels: any[] = [];
    class MockBroadcastChannel {
      name: string;
      onmessage: ((ev: MessageEvent) => void) | null = null;
      constructor(name: string) {
        this.name = name;
        channels.push(this);
      }
      postMessage(data: unknown) {
        for (const ch of channels) {
          if (ch !== this && ch.name === this.name && ch.onmessage) {
            ch.onmessage({ data } as MessageEvent);
          }
        }
      }
      close() {}
    }

    vi.stubGlobal('BroadcastChannel', MockBroadcastChannel);

    const receivedPres: any[] = [];
    const receivedFonts: any[] = [];
    const displayClient = new PresentationSyncClient('display', {
      onPresentationUpdate: (state) => receivedPres.push(state),
      onFontsUpdate: (fonts) => receivedFonts.push(fonts),
    });
    const panelClient = new PresentationSyncClient('panel', {});

    panelClient.publishPresentation({
      isLive: true,
      activeType: 'bible',
      bibleDisplayMode: 'lower-third',
      bible: {
        translationId: 'nlt',
        translationAbbr: 'NLT',
        translationName: 'New Living Translation',
        book: 'Genesis',
        chapter: 1,
        verse: 1,
        text: 'In the beginning God created the heavens and the earth.',
      },
      updatedAt: Date.now(),
      revision: 1,
    });

    panelClient.publishFonts([
      { id: 'f-1', name: 'MyCustomFont', dataUrl: 'data:font/woff2;base64,AAAA' },
    ]);

    expect(receivedPres).toHaveLength(1);
    expect(receivedPres[0].bibleDisplayMode).toBe('lower-third');
    expect(receivedPres[0].bible.book).toBe('Genesis');
    expect(receivedFonts).toHaveLength(1);
    expect(receivedFonts[0][0].name).toBe('MyCustomFont');

    panelClient.dispose();
    displayClient.dispose();
    vi.unstubAllGlobals();
  });
});

describe('Fixed Pixel Font Sizes & Lower Layout Minimums', () => {
  it('provides separate fixed px defaults for Full-Screen and Lower-Third and migrates legacy fontSizeScale', () => {
    expect(DEFAULT_DISPLAY_SETTINGS.fullscreenFontSizePx).toBe(64);
    expect(DEFAULT_DISPLAY_SETTINGS.lowerThirdFontSizePx).toBe(42);

    const migrated = normalizeDisplaySettings({
      fontSizeScale: 1.5,
      safeMarginPercent: 0,
      lowerThirdHeightPercent: 5,
    });
    expect(migrated.fullscreenFontSizePx).toBe(96);
    expect(migrated.lowerThirdFontSizePx).toBe(63);
    expect(migrated.safeMarginPercent).toBe(0);
    expect(migrated.lowerThirdHeightPercent).toBe(5);

    const explicit = normalizeDisplaySettings({
      fullscreenFontSizePx: 52,
      lowerThirdFontSizePx: 30,
      fontSizeScale: 1.5,
      textPaddingLeftPx: 48,
      textPaddingRightPx: 64,
    });
    expect(explicit.fullscreenFontSizePx).toBe(52);
    expect(explicit.lowerThirdFontSizePx).toBe(30);
    expect(explicit.textPaddingLeftPx).toBe(48);
    expect(explicit.textPaddingRightPx).toBe(64);
    expect(DEFAULT_DISPLAY_SETTINGS.textPaddingLeftPx).toBe(0);
    expect(DEFAULT_DISPLAY_SETTINGS.textPaddingRightPx).toBe(0);
    expect(DEFAULT_USER_PREFERENCES.uiFontSizePx).toBe(14.5);
    expect(DEFAULT_USER_PREFERENCES.uiRowHeightPx).toBe(54);
    expect(DEFAULT_USER_PREFERENCES.songbookAutoMerge).toBe(false);
  });
});

import { isAllowedSongbookEmail } from '../firebase/firebaseClients';
import { parseSongbookDocToSong, reconcileSongbookMerge } from '../utils/songbookSync';

describe('ET OAuth Allowlist & Songbook Two-Way Merge', () => {
  it('allows only edric.tkf@gmail.com and edricteo@et.com case-insensitively', () => {
    expect(isAllowedSongbookEmail('edric.tkf@gmail.com')).toBe(true);
    expect(isAllowedSongbookEmail('  EDRICTEO@ET.COM ')).toBe(true);
    expect(isAllowedSongbookEmail('someoneelse@gmail.com')).toBe(false);
    expect(isAllowedSongbookEmail('')).toBe(false);
    expect(isAllowedSongbookEmail(null)).toBe(false);
  });

  it('merges identical songs immediately, adds missing songs to both sides, and flags differing lyrics', () => {
    const identicalLocal = parseSongTXT('[Verse 1]\nPraise the Lord\nAmen', {
      id: 'local-1',
      title: 'Praise',
      artist: '',
    }).song;

    const conflictLocal = parseSongTXT('[Verse 1]\nLocal version line 1\nLocal line 2', {
      id: 'local-2',
      title: 'Gratitude',
      artist: 'Brandon Lake',
    }).song;

    const localOnly = parseSongTXT('[Chorus]\nOnly in BSP', {
      id: 'local-3',
      title: 'Local Exclusive',
      artist: 'CityAlight',
    }).song;

    const remoteDocs = [
      {
        id: 'fb-praise',
        title: 'Praise',
        artists: 'Elevation Worship, Brandon Lake',
        lyrics: '[Verse 1]\nPraise the Lord\nAmen',
      },
      {
        id: 'fb-gratitude',
        title: 'Gratitude',
        artists: 'Brandon Lake',
        lyrics: '[Verse 1]\nSongbook different lyric\nHallelujah',
      },
      {
        id: 'fb-only',
        title: 'Way Maker',
        artists: 'Sinach',
        lyrics: '[Chorus]\nYou are here\nMoving in our midst',
      },
    ];

    const res = reconcileSongbookMerge([identicalLocal, conflictLocal, localOnly], remoteDocs, {
      mode: 'manual-merge',
    });

    // Identical song merged with remote artists & docId
    const praise = res.mergedLocalSongs.find((s) => s.title === 'Praise');
    expect(praise?.songbookDocId).toBe('fb-praise');
    expect(praise?.artist).toBe('Elevation Worship, Brandon Lake');

    // Remote-only song added locally
    const wayMaker = res.mergedLocalSongs.find((s) => s.title === 'Way Maker');
    expect(wayMaker?.songbookDocId).toBe('fb-only');
    expect(wayMaker?.artist).toBe('Sinach');

    // Local-only song queued for Firestore creation
    expect(res.toCreateInRemote).toHaveLength(1);
    expect(res.toCreateInRemote[0].payload.title).toBe('Local Exclusive');
    expect(res.toCreateInRemote[0].payload.artists).toBe('CityAlight');

    // Same-title song with different lyrics triggers user conflict prompt
    expect(res.conflicts).toHaveLength(1);
    expect(res.conflicts[0].title).toBe('Gratitude');
  });

  it('auto-applies remote edits when local was untouched and removes remotely deleted linked songs in auto-sync mode', () => {
    const syncedSong = parseSongbookDocToSong({
      id: 'fb-1',
      title: 'Holy Forever',
      artists: 'Chris Tomlin',
      lyrics: '[Verse 1]\nA thousand generations',
    });

    const deletedRemotely = parseSongbookDocToSong({
      id: 'fb-deleted',
      title: 'Old Song',
      artists: 'Someone',
      lyrics: '[Verse 1]\nOld lyrics',
    });

    const res = reconcileSongbookMerge(
      [syncedSong, deletedRemotely],
      [
        {
          id: 'fb-1',
          title: 'Holy Forever',
          artists: 'Chris Tomlin, Bethel Music',
          lyrics: '[Verse 1]\nA thousand generations\nFalling down in worship',
        },
      ],
      { mode: 'auto-sync' }
    );

    expect(res.conflicts).toHaveLength(0);
    expect(res.removedLocalIds).toEqual([deletedRemotely.id]);
    expect(res.mergedLocalSongs).toHaveLength(1);
    expect(res.mergedLocalSongs[0].artist).toBe('Chris Tomlin, Bethel Music');
    expect(res.mergedLocalSongs[0].sections[0].lyrics).toEqual([
      'A thousand generations',
      'Falling down in worship',
    ]);
  });

  it('transfers artists both ways for matched songs and local-only artist edits in auto-sync', () => {
    // 1. Local has artist, remote has blank artists -> remote receives local artist
    const localWithArtist = parseSongTXT('[Chorus]\nYou are good', {
      id: 'l-1',
      title: 'Goodness',
      artist: 'Israel Houghton',
    }).song;

    // 2. Both have different artists with identical lyrics -> merged cleanly to both
    const localPartialArtist = parseSongTXT('[Chorus]\nHallelujah', {
      id: 'l-2',
      title: 'Firm Foundation',
      artist: 'Cody Carnes',
    }).song;

    const manualRes = reconcileSongbookMerge(
      [localWithArtist, localPartialArtist],
      [
        {
          id: 'r-1',
          title: 'Goodness',
          artists: '',
          lyrics: '[Chorus]\nYou are good',
        },
        {
          id: 'r-2',
          title: 'Firm Foundation',
          artists: 'Maverick City Music',
          lyrics: '[Chorus]\nHallelujah',
        },
      ],
      { mode: 'manual-merge' }
    );

    expect(manualRes.conflicts).toHaveLength(0);
    expect(manualRes.toUpdateInRemote).toHaveLength(2);
    expect(manualRes.toUpdateInRemote[0].payload.artists).toBe('Israel Houghton');
    expect(manualRes.toUpdateInRemote[1].payload.artists).toBe(
      'Maverick City Music, Cody Carnes'
    );
    expect(
      manualRes.mergedLocalSongs.find((s) => s.title === 'Firm Foundation')?.artist
    ).toBe('Maverick City Music, Cody Carnes');

    // 3. Auto-sync mode: user edits ONLY artist locally while remote is unchanged -> pushes local artist!
    const baseline = parseSongbookDocToSong({
      id: 'r-3',
      title: 'Trust In God',
      artists: 'Elevation Worship',
      lyrics: '[Chorus]\nI sought the Lord',
    });
    const locallyEditedArtist = {
      ...baseline,
      artist: 'Elevation Worship, Chris Brown',
    };
    const autoRes = reconcileSongbookMerge(
      [locallyEditedArtist],
      [
        {
          id: 'r-3',
          title: 'Trust In God',
          artists: 'Elevation Worship',
          lyrics: '[Chorus]\nI sought the Lord',
        },
      ],
      { mode: 'auto-sync' }
    );

    expect(autoRes.conflicts).toHaveLength(0);
    expect(autoRes.mergedLocalSongs[0].artist).toBe('Elevation Worship, Chris Brown');
    expect(autoRes.toUpdateInRemote).toHaveLength(1);
    expect(autoRes.toUpdateInRemote[0].payload.artists).toBe(
      'Elevation Worship, Chris Brown'
    );
  });

  it('assigns classification "Worship" to unclassified Songbook docs while preserving existing classifications', () => {
    const localMatched = parseSongTXT('[Chorus]\nLord I give You my heart', {
      id: 'l-matched',
      title: 'I Give You My Heart',
      artist: 'Hillsong',
    }).song;

    const remoteMissingClassMatched = {
      id: 'fb-matched-noclass',
      title: 'I Give You My Heart',
      artists: 'Hillsong',
      lyrics: '[Chorus]\nLord I give You my heart',
      classification: undefined,
    };

    const remoteMissingClassOnly = {
      id: 'fb-remote-noclass',
      title: 'Ocean Song',
      artists: 'Hillsong UNITED',
      lyrics: '[Chorus]\nSpirit lead me',
      classification: '',
    };

    const remoteHasClassOnly = {
      id: 'fb-remote-hasclass',
      title: 'Amazing Grace',
      artists: 'Traditional',
      lyrics: '[Verse 1]\nAmazing grace how sweet the sound',
      classification: 'Hymn',
    };

    const res = reconcileSongbookMerge(
      [localMatched],
      [remoteMissingClassMatched, remoteMissingClassOnly, remoteHasClassOnly],
      { mode: 'manual-merge' }
    );

    expect(res.conflicts).toHaveLength(0);
    // Only the two unclassified Songbook docs should be updated with classification: "Worship"
    expect(res.toUpdateInRemote).toHaveLength(2);
    expect(res.toUpdateInRemote.map((u) => [u.docId, u.classification])).toEqual([
      ['fb-matched-noclass', 'Worship'],
      ['fb-remote-noclass', 'Worship'],
    ]);
  });
});

describe('Songs General vs Demos Split', () => {
  it('places songs in Demos when artist or author is Demos, Planetshakers, or planetboom and General otherwise', () => {
    const sGeneral = parseSongTXT('[Chorus]\nAmazing grace', {
      id: 'g-1',
      title: 'Amazing Grace',
      artist: 'Elevation Worship, Brandon Lake',
    }).song;

    const sNoAuthor = parseSongTXT('[Chorus]\nPraise Him', {
      id: 'g-2',
      title: 'Praise Him',
      artist: '',
    }).song;

    const sDemos = parseSongTXT('[Chorus]\nDemo chorus', {
      id: 'd-1',
      title: 'New Sound',
      artist: 'Demos',
    }).song;

    const sPlanetshakers = parseSongTXT('[Chorus]\nEndless praise', {
      id: 'd-2',
      title: 'Endless Praise',
      artist: 'Planetshakers',
    }).song;

    const sPlanetboom = parseSongTXT('[Chorus]\nRun to You', {
      id: 'd-3',
      title: 'Run To You',
      artist: 'planetboom',
    }).song;

    const sMultiWithPlanetshakers = parseSongTXT('[Chorus]\nTurn it up', {
      id: 'd-4',
      title: 'Turn It Up',
      artist: 'Someone Else, Planetshakers',
    }).song;

    const sAuthorField = parseSongTXT('[Chorus]\nLegacy demo', {
      id: 'd-5',
      title: 'Legacy Demo',
      artist: '',
      author: 'PlanetBoom',
    }).song;

    expect(getSongCategory(sGeneral)).toBe('general');
    expect(getSongCategory(sNoAuthor)).toBe('general');
    expect(getSongCategory(sDemos)).toBe('demos');
    expect(getSongCategory(sPlanetshakers)).toBe('demos');
    expect(getSongCategory(sPlanetboom)).toBe('demos');
    expect(getSongCategory(sMultiWithPlanetshakers)).toBe('demos');
    expect(getSongCategory(sAuthorField)).toBe('demos');

    const { general, demos } = partitionSongsByCategory([
      sPlanetshakers,
      sGeneral,
      sDemos,
      sNoAuthor,
      sPlanetboom,
      sMultiWithPlanetshakers,
      sAuthorField,
    ]);

    expect(general.map((s) => s.title)).toEqual(['Amazing Grace', 'Praise Him']);
    expect(demos.map((s) => s.title)).toEqual([
      'Endless Praise',
      'Legacy Demo',
      'New Sound',
      'Run To You',
      'Turn It Up',
    ]);
  });
});

describe('BILY Features: Book Sorting, Lyric Break Helper & Display Defaults', () => {
  it('sorts Bible books chronologically or alphabetically', () => {
    const unorderedBooks = [
      { name: 'Psalms', order: 19, chapters: [] },
      { name: 'Genesis', order: 1, chapters: [] },
      { name: 'Acts', order: 44, chapters: [] },
      { name: 'Exodus', order: 2, chapters: [] },
    ];

    expect(sortBibleBooks(unorderedBooks, 'chronological').map((b) => b.name)).toEqual([
      'Genesis',
      'Exodus',
      'Psalms',
      'Acts',
    ]);

    expect(sortBibleBooks(unorderedBooks, 'alphabetical').map((b) => b.name)).toEqual([
      'Acts',
      'Exodus',
      'Genesis',
      'Psalms',
    ]);
  });

  it('inserts a slide break at the exact cursor location and describes cursor position', () => {
    const raw = 'Ive got Joy\nJoy of the Lord\nGiving me strength';
    const firstNewlinePos = raw.indexOf('\n'); // Right at the end of "Ive got Joy"

    const info = describeLyricCursorLocation(raw, firstNewlinePos);
    expect(info.lineNumber).toBe(1);
    expect(info.beforeOnLine).toBe('Ive got Joy');
    expect(info.afterOnLine).toBe('');
    expect(info.nextLine).toBe('Joy of the Lord');

    const inserted = insertLyricBreakAtLocation(raw, firstNewlinePos);
    expect(inserted.nextText).toBe('Ive got Joy\n\nJoy of the Lord\nGiving me strength');

    // Calling again at the same break boundary avoids creating triple newlines
    const idempotent = insertLyricBreakAtLocation(inserted.nextText, inserted.nextCursorPos);
    expect(idempotent.nextText).toBe('Ive got Joy\n\nJoy of the Lord\nGiving me strength');

    // Splitting inside the middle of a line inserts clean blank line separation
    const midLine = 'Praise the Lord O my soul';
    const midPos = midLine.indexOf('O my soul');
    const midInserted = insertLyricBreakAtLocation(midLine, midPos);
    expect(midInserted.nextText).toBe('Praise the Lord\n\nO my soul');
  });

  it('maps the on-screen 2-line slide directly to its exact raw lyrics offset including repeated sections', () => {
    const raw = [
      '[Verse 1]',
      'Ive got Joy',
      'Joy of the Lord',
      '',
      'Giving me strength',
      '',
      '[Chorus]',
      'Sing hallelujah',
      'Praise His name',
      '',
      '[Verse 2]',
      'Walk in the light',
      'Day after day',
      '',
      '[Chorus]',
      'Sing hallelujah',
      'Praise His name',
    ].join('\n');

    const { song } = parseSongTXT(raw, { id: 'joy', title: 'Joy' });
    const slides = computeSongSlides(song);
    // Slides:
    // 0: Verse 1 [Ive got Joy, Joy of the Lord]
    // 1: Verse 1 [Giving me strength]
    // 2: Chorus #1 [Sing hallelujah, Praise His name]
    // 3: Verse 2 [Walk in the light, Day after day]
    // 4: Chorus #2 [Sing hallelujah, Praise His name]
    expect(slides).toHaveLength(5);

    const firstSlideLoc = findSlideLocationInRawText(song, raw, 0);
    expect(firstSlideLoc?.lines).toEqual(['Ive got Joy', 'Joy of the Lord']);
    expect(firstSlideLoc?.lineNumbers).toEqual([2, 3]);
    expect(firstSlideLoc?.sectionTitle).toBe('Verse 1');
    // Inserting a line break right at cursorOffset splits those exact 2 lines cleanly
    const split = insertLyricBreakAtLocation(raw, firstSlideLoc!.cursorOffset);
    expect(split.nextText.startsWith('[Verse 1]\nIve got Joy\n\nJoy of the Lord\n')).toBe(true);

    // Repeated Chorus #2 resolves to lines 16–17, NOT Chorus #1 (lines 8–9)
    const secondChorusLoc = findSlideLocationInRawText(song, raw, 4);
    expect(secondChorusLoc?.sectionTitle).toBe('Chorus');
    expect(secondChorusLoc?.lines).toEqual(['Sing hallelujah', 'Praise His name']);
    expect(secondChorusLoc?.lineNumbers).toEqual([16, 17]);
    expect(raw.slice(secondChorusLoc!.startOffset, secondChorusLoc!.endOffset)).toBe(
      'Sing hallelujah\nPraise His name'
    );
  });

  it('provides BILY defaults for Bible animation, Song Details overlay, and book sort order', () => {
    expect(DEFAULT_DISPLAY_SETTINGS.bibleTransition).toBe('fade');
    expect(DEFAULT_DISPLAY_SETTINGS.showSongDetails).toBe(false);
    expect(DEFAULT_DISPLAY_SETTINGS.showSongArtist).toBe(true);
    expect(DEFAULT_DISPLAY_SETTINGS.songDetailsPosition).toBe('bottom-left');
    expect(DEFAULT_USER_PREFERENCES.bibleBookSortOrder).toBe('chronological');

    const normalized = normalizeDisplaySettings({
      transition: 'zoom',
      bibleTransition: 'blur-fade',
      showSongDetails: true,
      showSongArtist: false,
      songDetailsPosition: 'top-right',
    });
    expect(normalized.bibleTransition).toBe('blur-fade');
    expect(normalized.showSongDetails).toBe(true);
    expect(normalized.showSongArtist).toBe(false);
    expect(normalized.songDetailsPosition).toBe('top-right');
  });
});

import {
  buildEtOAuthAuthorizeUrl,
  isValidOpaqueOAuthCode,
  reconcileEtOAuthProfile,
  validateOAuthCodeRecord,
} from '../utils/etOAuth';

describe('ET OAuth Single-Use Code Exchange & Profile Reconciliation', () => {
  it('builds redirect URL with canonical redirect_uri and client_name', () => {
    const url = buildEtOAuthAuthorizeUrl('https://bily.app', '/control', 'BILY');
    const parsed = new URL(url);
    expect(parsed.origin).toBe('https://et-central.softr.app');
    expect(parsed.searchParams.get('redirect_uri')).toBe('https://bily.app/control');
    expect(parsed.searchParams.get('client_name')).toBe('BILY');
  });

  it('accepts only safe opaque authorization codes', () => {
    expect(isValidOpaqueOAuthCode('9f8e7d6c5b4a3210')).toBe(true);
    expect(isValidOpaqueOAuthCode('code_ABC-123456')).toBe(true);
    expect(isValidOpaqueOAuthCode('')).toBe(false);
    expect(isValidOpaqueOAuthCode('   ')).toBe(false);
    expect(isValidOpaqueOAuthCode('../admin')).toBe(false);
    expect(isValidOpaqueOAuthCode('foo/bar')).toBe(false);
  });

  it('validates used === false, expiry timestamp, and redirectOrigin', () => {
    const now = 1_700_000_000_000;
    const baseRecord = {
      used: false,
      expiresAtMs: now + 60_000,
      redirectOrigin: 'https://bily.app',
      email: '  Edric.Tkf@gmail.com ',
      uid: 'uid-123',
      displayName: 'Edric Teo',
      photoURL: 'https://example.com/avatar.png',
    };

    const valid = validateOAuthCodeRecord(baseRecord, 'https://bily.app', now);
    expect(valid.ok).toBe(true);
    if (valid.ok) {
      expect(valid.email).toBe('edric.tkf@gmail.com');
      expect(valid.uid).toBe('uid-123');
    }

    expect(validateOAuthCodeRecord({ ...baseRecord, used: true }, 'https://bily.app', now).ok).toBe(false);
    expect(validateOAuthCodeRecord({ ...baseRecord, expiresAtMs: now - 1 }, 'https://bily.app', now).ok).toBe(false);
    expect(validateOAuthCodeRecord(baseRecord, 'https://evil.example', now).ok).toBe(false);
    expect(validateOAuthCodeRecord(undefined, 'https://bily.app', now).ok).toBe(false);
  });

  it('strips sensitive fields from matched user profile and blocks disabled accounts', () => {
    const active = reconcileEtOAuthProfile({
      docId: 'firestore-uid-99',
      profileData: {
        displayName: 'Edric Teo',
        role: 'owner',
        status: 'active',
        pin: '1234',
        pinLoginCode: '999999',
        adminSecret2FA: 'TOPSECRET',
        photoURL: 'javascript:alert(1)',
      },
      verifiedEmail: 'edric.tkf@gmail.com',
      fallbackUid: 'code-uid',
      fallbackPhotoUrl: 'https://cdn.example.com/photo.jpg',
    });

    expect(active.ok).toBe(true);
    if (active.ok) {
      expect(active.user.uid).toBe('firestore-uid-99');
      expect(active.user.email).toBe('edric.tkf@gmail.com');
      expect(active.user.displayName).toBe('Edric Teo');
      expect(active.user.photoURL).toBe('');
      expect((active.user as any).pin).toBeUndefined();
      expect((active.user as any).pinLoginCode).toBeUndefined();
      expect((active.user as any).adminSecret2FA).toBeUndefined();
    }

    const disabled = reconcileEtOAuthProfile({
      docId: 'disabled-uid',
      profileData: { status: 'disabled', displayName: 'Blocked User' },
      verifiedEmail: 'edric.tkf@gmail.com',
    });
    expect(disabled.ok).toBe(false);

    const fallbackOnly = reconcileEtOAuthProfile({
      profileData: null,
      verifiedEmail: 'edricteo@et.com',
      fallbackUid: 'fallback-1',
      fallbackDisplayName: 'Edric',
      fallbackPhotoUrl: 'https://cdn.example.com/p.png',
    });
    expect(fallbackOnly.ok).toBe(true);
    if (fallbackOnly.ok) {
      expect(fallbackOnly.user).toEqual({
        uid: 'fallback-1',
        email: 'edricteo@et.com',
        displayName: 'Edric',
        photoURL: 'https://cdn.example.com/p.png',
      });
    }
  });
});



